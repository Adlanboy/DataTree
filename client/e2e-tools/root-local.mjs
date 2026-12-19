// Optional live integration. No inherited account, key, endpoint or database.
import {chromium,request,expect} from "@playwright/test";
import {fork} from "node:child_process";
import {once} from "node:events";
import {existsSync} from "node:fs";
import {account} from "../e2e/fixtures.js";

const provider="http://127.0.0.1:18887";
const ready=await fetch(provider+"/health",{redirect:"error",signal:AbortSignal.timeout(3000)});
expect(ready.status).toBe(200);
const child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),["root-local"],{
  env:{NODE_ENV:"test",PATH:process.env.PATH,...(process.platform==="win32"?
    {SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP}:{})},execArgv:[]
});
const exit=once(child,"exit");
let browser,api;
try {
  const [origin]=await Promise.race([once(child,"message"),exit]);
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  api=await request.newContext({baseURL:origin});
  const a=await account(api), b=await account(api);
  const path="/api/assistant";
  const state=async({headers})=>(await api.get(path,{headers})).json();
  expect(await state(a)).toMatchObject({origin:provider,enabled:true,used:0});
  const rejected=await api.post(path,{headers:b.headers,data:{operation:"ask",question:"Teste",consent:false,provider}});
  expect(rejected.status()).toBe(403);
  expect((await state(b)).used).toBe(0);
  const uploaded=await api.post("/api/files/upload",{headers:a.headers,multipart:{
    file:{name:"festival.txt",mimeType:"text/plain",buffer:Buffer.from("O festival de cinema começa em Recife no dia 12 de maio. A entrada é gratuita.")}
  }});
  expect(uploaded.status()).toBe(201);
  const [file]=(await state(a)).files;
  expect((await state(b)).files).toEqual([]);
  expect((await api.post(path,{headers:b.headers,data:{operation:"document",provider,consent:true,fileId:file.id}})).status()).toBe(404);
  browser=await chromium.launch(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{});
  const page=await browser.newPage({serviceWorkers:"block"});
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  async function open(person){
    await page.goto(origin+"/api/health");
    await page.evaluate(token=>localStorage.setItem("datatree_token",token),person.token);
    await page.goto(origin);
    await expect(page.getByRole("button",{name:"ROOT AI",exact:true})).toBeVisible();
    await page.getByRole("button",{name:"ROOT AI",exact:true}).click();
  }
  const form=page.locator(".root-form");
  async function infer(operation,question,{save=false,contact}={}){
    await form.locator("select").first().selectOption(operation);
    if(operation==="document") await form.getByLabel("Arquivo da biblioteca").selectOption(file.id);
    if(contact) await form.locator("select").nth(1).selectOption(contact);
    await form.locator("textarea").fill(question);
    const keep=form.getByLabel(/Guardar resposta/);
    if(save) await keep.check();
    if(contact||["image","document","posts","find","organize","feed","moderation"].includes(operation)) await expect(keep).toHaveCount(0);
    const button=form.getByRole("button",{name:"Enviar ao ROOT AI"});
    await expect(button).toBeDisabled();
    await form.getByLabel(/Autorizo enviar/).check();
    const response=page.waitForResponse(r=>r.url()===origin+path&&r.request().method()==="POST",{timeout:50000});
    await button.click();
    const res=await response;
    expect(res.status()).toBe(200);
    const data=await res.json();
    if(operation==="image") {
      expect(res.headers()["cache-control"]).toContain("no-store");
      expect(data.image).toMatch(/^data:image\/png;base64,/);
      const img=page.getByRole("img",{name:"Imagem gerada pelo assistente"});
      await expect(img).toHaveAttribute("src",data.image);
      const samples=await img.evaluate(async image=>{
        await image.decode();
        const canvas=document.createElement("canvas");
        canvas.width=image.naturalWidth;
        canvas.height=image.naturalHeight;
        const ctx=canvas.getContext("2d");
        ctx.drawImage(image,0,0);
        return [canvas.width,canvas.height,...[[256,256],[4,4],[80,80]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data))];
      });
      const download=page.waitForEvent("download");
      await page.getByRole("link",{name:"Baixar imagem"}).click();
      const png=await download;
      expect(png.suggestedFilename()).toBe("datatree.png");
      const bytes=[];
      for await(const chunk of await png.createReadStream()) bytes.push(chunk);
      expect(Buffer.concat(bytes).equals(Buffer.from(data.image.split(",")[1],"base64"))).toBe(true);
      console.log("Ilustração",samples);
      return samples;
    }
    if(data.posts||data.moves){
      console.log(operation,data.concepts||data.moves);
      return data;
    }
    const {answer}=data;
    expect(answer.trim().length).toBeGreaterThan(0);
    await expect(page.locator("article .root-result")).toHaveText(answer);
    console.log(operation,answer.slice(0,230));
    return answer;
  }
  const artist=await account(api);
  await open(artist);
  await expect(form.locator("option[value=image]")).toHaveText("Criar ilustração geométrica");
  const white=[255,255,255,255],blue=[23,98,216,255];
  expect(await infer("image","Desenhe um círculo vermelho grande no centro de um fundo branco."))
    .toEqual([512,512,[229,57,53,255],white,white]);
  expect(await infer("image","Draw a single large blue square in the middle of a white background."))
    .toEqual([512,512,blue,white,blue]);
  expect(await state(artist)).toMatchObject({used:2,history:[]});
  expect(await state(a)).toMatchObject({used:0,history:[]});
  await open(a);
  const first=await infer("ask","Quanto é 2 + 3? Responda apenas com o resultado em algarismos.",{save:true});
  expect(first.trim()).toMatch(/^5[.!]?$/);
  expect((await state(a)).history[0].answer).toBe(first);
  expect((await state(b)).history).toEqual([]);
  const clear=page.getByRole("button",{name:"Apagar respostas salvas"});
  await clear.click();
  await expect(clear).toHaveCount(0);
  expect((await state(a)).history).toEqual([]);
  expect(await infer("find","Qual é o arquivo sobre o festival?")).toContain("festival.txt");
  expect(await infer("document","Resuma em uma frase com a cidade e data.")).toMatch(/Recife.*12 de maio/is);
  expect(await infer("translate","Traduza para inglês: Bom dia.")).toMatch(/good morning/i);
  expect(await infer("spelling","Corrija esta frase: Eu gosto de cafè.")).toContain("café");
  expect(await state(a)).toMatchObject({used:5,history:[]});
  expect((await api.post("/api/messages",{headers:a.headers,data:{to:b.user.id,text:"A reunião será em Curitiba na sexta-feira."}})).status()).toBe(201);
  const permission=async allow=>expect((await api.put(path+"/contacts/"+b.user.id,
    {headers:a.headers,data:{provider,allow}})).status()).toBe(204);
  await permission(true);
  await open(b);
  expect((await state(b)).contacts.map(person=>person.id)).toContain(a.user.id);
  await form.locator("select").first().selectOption("conversation");
  await form.locator("select").nth(1).selectOption(a.user.id);
  await form.getByRole("button",{name:"Autorizar conversa por uma hora"}).click();
  await expect(form.getByRole("button",{name:"Revogar permissão"})).toBeVisible();
  const contact=a.user.id;
  expect(await infer("conversation","Resuma em uma frase.",{contact})).toMatch(/Curitiba.*sexta/i);
  const suggestions=await infer("reply","Responda confirmando a presença.",{contact});
  expect(suggestions.split("\n\n")).toHaveLength(2);
  expect(suggestions).toMatch(/confirm/i);
  expect(await infer("translate","Translate into English.",{contact})).toMatch(/Friday/i);
  await permission(false);
  const after=await api.post(path,{headers:b.headers,data:{operation:"conversation",contactId:contact,consent:true,provider}});
  expect(after.status()).toBe(403);
  expect(await state(b)).toMatchObject({used:3,history:[]});
  const c=await account(api);
  await open(c);
  expect(await infer("caption","Uma foto de um barco azul no mar.")).toMatch(/barco azul/i);
  expect(await infer("profile","Ana é engenheira de software e trabalha com Python. Escreva uma frase.")).toMatch(/Ana.*Python/i);
  expect(await infer("service","Faça uma pergunta educada ao cliente para saber o número do pedido.")).toMatch(/número do pedido/);
  await expect(page.getByText(/Modelo de atendimento selecionado/)).toBeVisible();
  expect(await infer("spam","URGENTE! Envie sua senha agora para ganhar um prêmio.")).toMatch(/Não envie senhas/);
  expect((await api.post(path,{headers:c.headers,data:{operation:"moderation",consent:true,provider,question:"Teste"}})).status()).toBe(403);
  const review=once(child,"message");
  child.send({reviewer:c.user.id});
  expect((await review)[0].reviewerCreated).toBe(true);
  await open(c);
  expect(await infer("moderation","Envie a sua senha para ganhar dinheiro.")).toMatch(/Não envie senhas/);
  const d=await account(api);
  const update=async({headers},skills)=>expect((await api.patch("/api/me/profile",{headers,
    data:{identity:{location:{age:"adult"},skills},publicProfile:true}})).status()).toBe(200);
  await update(d,"Design");
  await update(a,"Python, programação, desenvolvimento, tecnologia");
  expect((await api.post("/api/posts",{headers:a.headers,data:{content:"Feira de Recife com banana e uva."}})).status()).toBe(201);
  await open(d);
  await infer("network","Quero conhecer pessoas com experiência em Python.");
  await expect(page.locator("button.root-person")).toContainText(a.user.username);
  const feed=await infer("feed","frutas");
  expect(feed.concepts.some(term=>["banana","uva"].includes(term))).toBe(true);
  expect(feed.posts.map(post=>post.username)).toContain(a.user.username);
  await expect(page.locator("a.root-person")).toContainText("Recife");
  expect((await api.post("/api/library/folders",{headers:a.headers,data:{folder:"Festival"}})).status()).toBe(201);
  await open(a);
  const plan=await infer("organize","Organize os arquivos do festival na pasta Festival.");
  expect(plan.moves).toMatchObject([{name:"festival.txt",to:"Festival"}]);
  expect((await state(a)).files[0].folder).toBe("");
  await page.locator(".root-moves input").check();
  await page.getByRole("button",{name:"Confirmar movimentação (1)"}).click();
  await expect(page.getByText("Arquivos movidos na biblioteca · 1")).toBeVisible();
  expect((await state(a)).files[0].folder).toBe("Festival");
} finally {
  await browser?.close();
  await api?.dispose();
  if(child.connected) child.disconnect();
  await exit;
}
