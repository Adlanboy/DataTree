// Only the known public Whisper sample is accepted. No microphone, personal media or remote provider.
import {chromium,request,expect} from "@playwright/test";
import {execFileSync,fork} from "node:child_process";
import {once} from "node:events";
import {existsSync,readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {account} from "../e2e/fixtures.js";
const provider="http://127.0.0.1:18888";
const audio=readFileSync(process.argv[2]);
expect(createHash("sha256").update(audio).digest("hex")).toBe("59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e");
expect((await fetch(provider+"/health",{redirect:"error",signal:AbortSignal.timeout(3000)})).ok).toBe(true);
const video=execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=128x96:r=5",
  "-f","wav","-i","pipe:0","-t","11","-threads","1","-c:v","libvpx","-c:a","libopus","-f","webm","pipe:1"],{input:audio});
const child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),["speech"],{
  env:{NODE_ENV:"test",PATH:process.env.PATH,...(process.platform==="win32"?
    {SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP}:{})},execArgv:[]
});
const exit=once(child,"exit");
let api,browser;
try{
  const [origin]=await Promise.race([once(child,"message"),exit]);
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  api=await request.newContext({baseURL:origin});
  const owner=await account(api),recipient=await account(api);
  const headers=owner.headers;
  const upload=async (buffer,name,mimeType)=>{
    const res=await api.post("/api/files/upload",{headers,multipart:{file:{name,mimeType,buffer}}});
    expect(res.status()).toBe(201);
    return (await res.json()).id;
  };
  const fileId=await upload(video,"fala.webm","video/webm");
  const attachmentFileId=await upload(audio,"fala.wav","audio/wav");
  const message=await api.post("/api/messages",{headers,data:{to:recipient.user.id,attachmentFileId,text:"Fala"}});
  expect(message.status()).toBe(201);
  const {id:messageId}=await message.json();
  const data={operation:"transcribe",messageId,provider,consent:true};
  const assist="/api/assistant";
  expect((await api.post(assist,{headers:recipient.headers,data})).status()).toBe(404);
  expect((await api.post(assist,{headers,data:{...data,consent:false}})).status()).toBe(403);
  browser=await chromium.launch(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{});
  const page=await browser.newPage();
  page.setDefaultTimeout(9000);
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),owner.token);
  await page.goto(origin+"/?profile="+recipient.user.username);
  const button=name=>page.getByRole("button",{name,exact:true}).first();
  await button("Enviar mensagem").click();
  await page.getByText("Transcrever meu áudio",{exact:true}).click();
  const state=async()=>(await api.get(assist,{headers})).json();
  await expect(button("Autorizar e transcrever")).toBeEnabled();
  expect((await state()).used).toBe(0);
  await button("Autorizar e transcrever").click();
  await expect(page.locator(".chat-transcription [role=status]")).toContainText(/country can do for you/i,{timeout:48000});
  expect(await state()).toMatchObject({used:1,history:[]});
  expect((await api.delete("/api/messages/attachments/"+messageId,{headers})).status()).toBe(204);
  expect((await api.post(assist,{headers,data})).status()).toBe(404);
  console.log("Áudio enviado, consentimento e revogação conferidos");
  await button("Arquivos").click();
  await button("Mais opções de fala.webm").click();
  await page.getByText("Gerar legendas com ROOT AI").click();
  const generate=button("Gerar transcrição com tempos");
  await expect(generate).toBeDisabled();
  await page.getByLabel(/Autorizo o envio do áudio/).check();
  await generate.click();
  const draft=page.getByLabel("Revisar WebVTT");
  await expect(draft).toHaveValue(/^WEBVTT/,{timeout:48000});
  const captions=await draft.inputValue();
  expect(captions).toMatch(/^WEBVTT\s+00:00:\d{2}\.\d{3} --> /);
  const spoken=captions.split("\n").filter(line=>!line.includes("-->")).join(" ").replace(/\s+/g," ");
  expect(spoken).toMatch(/country can do for you/i);
  const ends=Array.from(captions.matchAll(/--> 00:00:([\d.]+)/g),m=>Number(m[1]));
  expect(Math.max(...ends)).toBeLessThan(11.2);
  const stream="/api/files/"+fileId+"/stream";
  expect((await (await api.post(stream,{headers})).json()).captions).toBe(false);
  await button("Aplicar e substituir legendas").click();
  await expect(page.getByText("Legendas atualizadas.",{exact:true})).toBeVisible();
  expect((await api.get(stream+"/captions")).ok()).toBe(true);
  expect(await (await api.get(stream+"/captions")).text()).toBe(captions);
  expect(await state()).toMatchObject({used:2,history:[]});
  console.log("Vídeo, WebVTT revisado, persistência autenticada e cota conferidos");
}finally{
  await browser?.close();
  await api?.dispose();
  if(child.connected) child.disconnect();
  await exit;
}
