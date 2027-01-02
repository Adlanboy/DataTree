import {tone} from "./fixtures.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test as base } from "@playwright/test";

const click=(p,name) => p.getByRole("button",{name,exact:true}).click();
async function language(page,locale) {
  const tab=await page.context().newPage();
  try {
    await tab.goto(new URL("/api/health",page.url()).href);
    await tab.evaluate(value=>localStorage.setItem("datatree_language",value),locale);
    await expect(page.locator("html")).toHaveAttribute("lang",locale);
  } finally {await tab.close();}
}
const test=base.extend({
  peer: async ({page,browser,request,baseURL},use) => {
    page.setDefaultTimeout(12000);
    async function register() {
      const username="cam"+randomUUID().slice(0,8);
      const response=await request.post("/api/auth/register",{data:{
        name:username,username,email:username+"@example.org",password:randomUUID(),
      }});
      expect(response.status()).toBe(201);
      return response.json();
    }
    const a=await register(), b=await register();
    const peer=await browser.newPage({baseURL,permissions:["camera","microphone"]});
    peer.setDefaultTimeout(12000);
    async function open(p,from,to) {
      await p.goto("/");
      await p.evaluate((token) => localStorage.setItem("datatree_token",token),from.token);
      await p.goto("/?profile="+to.user.username);
      await click(p,"Enviar mensagem");
    }
    try {
      await request.patch("/api/me/message-privacy",{headers:{Authorization:"Bearer "+a.token},data:{policy:"everyone",activity:true}});
      await open(page,a,b);
      await open(peer,b,a);
      await page.getByLabel("Escreva uma mensagem").fill("Convite para videochamada");
      await click(page,"Enviar");
      await expect(peer.locator(".chat-messages").getByText("Convite para videochamada")).toBeVisible();
      await use(peer);
    } finally { await peer.close(); }
  },
});
test.use({
  launchOptions:{
    ...(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{}),
    args:["--use-fake-device-for-media-stream"],
  },
  permissions:["camera","microphone"],
});
test.setTimeout(70000);
test("captura, gravação, revisão e consumo de mídia com dispositivos virtuais", async ({page,peer}) => {
  await click(page,"Gravar áudio");
  await expect(peer.getByText("Gravando áudio…")).toBeVisible({timeout:12000});
  await click(page,"Pausar");
  await click(page,"Retomar");
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Gravando");
  await expect(page.getByRole("timer")).toHaveText(/^[1-9][0-9]*s$/);
  await click(page,"Parar e revisar");
  await click(page,"1,5×");
  await expect(page.locator("audio")).toHaveJSProperty("playbackRate",1.5);
  await page.getByLabel("Legenda").fill("Cancelar");
  const audio=page.locator(".chat-studio audio");
  const source=await audio.getAttribute("src");
  await language(page,"en");
  await expect(page.getByRole("dialog",{name:"Voice message"})).toBeVisible();
  await expect(page.getByLabel("Caption")).toHaveValue("Cancelar");
  await expect(audio).toHaveAttribute("src",source);
  await expect(page.getByRole("button",{name:"1.5×"})).toHaveAttribute("aria-pressed","true");
  await page.getByLabel("View once").check();
  await expect(page.getByText(/The caption stays in the chat/)).toBeVisible();
  await language(page,"pt-BR");
  await expect(page.getByLabel("Visualização única")).toBeChecked();
  await click(page,"Enviar uma vez");
  await peer.getByRole("button",{name:/Abrir áudio uma vez/}).click();
  await click(peer,"Abrir agora");
  await expect(peer.locator("audio")).toHaveJSProperty("readyState",4);
  await click(peer.getByRole("dialog"),"Fechar");
  await click(page,"Câmera e galeria");
  await expect(page.locator(".chat-studio video")).toHaveJSProperty("readyState",4);
  await click(page,"Alternar câmera");
  await expect(page.locator(".chat-studio video")).toHaveJSProperty("readyState",4);
  await click(page,"Fotografar");
  await expect(page.locator(".chat-studio img")).toBeVisible();
  await click(page,"Recortar quadrado central");
  await expect.poll(async () => page.locator(".chat-studio img").evaluate((el) =>
    el.naturalWidth>0 && el.naturalHeight===el.naturalWidth)).toBe(true);
  await click(page,"Cancelar");
  await click(page,"Câmera e galeria");
  await click(page,"Gravar vídeo com som");
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Gravando");
  await expect(page.getByRole("timer")).toHaveText(/^[1-9][0-9]*s$/);
  await click(page,"Parar e revisar");
  await page.getByLabel("Visualização única").check();
  await click(page,"Enviar uma vez");
  await peer.getByRole("button",{name:/Abrir vídeo uma vez/}).click();
  await click(peer,"Abrir agora");
  await expect(peer.locator(".chat-studio video")).toHaveJSProperty("readyState",4);
  await click(peer.getByRole("dialog"),"Fechar");
});

async function startVideoCall(page,peer) {
  await click(page,"Opções da conversa");
  await click(page,"Videochamada");
  await click(page,"Ligar");
  await click(peer,"Aceitar");
  await expect(page.getByText("Em chamada")).toBeVisible({timeout:15000});
  await expect(peer.getByText("Em chamada")).toBeVisible({timeout:15000});
  for (const tab of [page, peer]) {
    const contact = tab.getByLabel("Contato", { exact: true });
    await expect.poll(() => contact.evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
    await expect.poll(() => contact.evaluate((video) => video.srcObject?.getAudioTracks()[0]?.readyState)).toBe("live");
  }
}

test("videochamada e chamada de voz entre duas contas, com desligamento", async ({page,peer}) => {
  await startVideoCall(page,peer);
  await click(page,"Silenciar microfone");
  await language(page,"en");
  await expect(page.getByText("In call",{exact:true})).toBeVisible();
  await click(page,"Unmute microphone");
  await expect(page.getByLabel("Contact",{exact:true})).toHaveJSProperty("readyState",4);
  await language(page,"pt-BR");
  await expect(page.getByRole("button",{name:"Silenciar microfone"})).toBeVisible();
  await click(page,"Desligar");
  await expect(peer.getByText("Em chamada")).toHaveCount(0,{timeout:12000});
  await click(peer,"Opções da conversa");
  await click(peer,"Chamada de voz");
  await click(peer,"Ligar");
  await click(page,"Aceitar");
  for (const tab of [page, peer]) {
    await expect(tab.getByText("Em chamada")).toBeVisible({timeout:15000});
    const contact = tab.getByLabel("Contato", { exact: true });
    await expect.poll(() => contact.evaluate((video) => video.srcObject?.getAudioTracks()[0]?.readyState)).toBe("live");
    expect(await contact.evaluate((video) => video.srcObject.getVideoTracks().length)).toBe(0);
  }
  await click(page,"Desligar");
  await expect(peer.getByText("Em chamada")).toHaveCount(0,{timeout:12000});
});

test("compartilhamento de tela transmite quadros e libera a fonte ao parar ou desligar", async ({page,peer}) => {
  // Replace only the display picker in the sender's disposable context.
  // No window, desktop or tab is ever captured.
  const source = await page.evaluateHandle(() => {
    const screen = { deny:true };
    navigator.mediaDevices.getDisplayMedia = async () => {
      if (screen.deny) throw new DOMException("Cancelado","NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(12);
      const [track] = stream.getVideoTracks();
      screen.track = track;
      let frame = 0;
      const draw = () => {
        if (track.readyState === "ended") return;
        ctx.fillStyle = ++frame % 2 ? "#fa00fa" : "#ff00ff";
        ctx.fillRect(0,0,canvas.width,canvas.height);
        setTimeout(draw,80);
      };
      draw();
      return stream;
    };
    return screen;
  });
  await startVideoCall(page,peer);
  const local = page.getByLabel("Minha câmera",{exact:true});
  const camera = await local.evaluate(v => v.srcObject.id);
  const remote = peer.getByLabel("Contato",{exact:true});
  const seesScreen = () => remote.evaluate(video => {
    if (video.readyState < 2) return null;
    const pixel = document.createElement("canvas").getContext("2d");
    pixel.drawImage(video,0,0,1,1);
    const [r,g,b] = pixel.getImageData(0,0,1,1).data;
    return r > 200 && g < 50 && b > 200;
  });
  await expect.poll(seesScreen).toBe(false);
  await click(page,"Compartilhar tela");
  await expect(page.getByText("Compartilhamento de tela indisponível.")).toBeVisible();
  expect(await local.evaluate(v => v.srcObject.id)).toBe(camera);
  await source.evaluate(s => { s.deny = false; });
  for (const action of ["Parar compartilhamento","ended","Desligar"]) {
    await click(page,"Compartilhar tela");
    await expect.poll(seesScreen).toBe(true);
    expect(await remote.evaluate(v => v.srcObject.getAudioTracks()[0].readyState)).toBe("live");
    if (action === "ended") {
      await source.evaluate(s => {
        s.track.stop();
        // stop() alone doesn't dispatch the browser's external termination event.
        s.track.dispatchEvent(new Event("ended"));
      });
    } else {
      await click(page,action);
    }
    await expect.poll(() => source.evaluate(s => s.track.readyState)).toBe("ended");
    if (action !== "Desligar") {
      await expect.poll(() => local.evaluate(v => v.srcObject.id)).toBe(camera);
      await expect.poll(seesScreen).toBe(false);
    }
  }
  await expect(peer.getByText("Em chamada")).toHaveCount(0,{timeout:12000});
});

test("player desenha amostras reais de um tom recebido e respeita movimento reduzido", async ({page,peer})=>{
  const wav=tone();
  await click(page,"Anexar arquivo");
  await page.getByLabel("Escolher arquivo do aparelho").setInputFiles({name:"tom.wav",mimeType:"audio/wav",buffer:wav});
  await click(page,"Enviar");
  await peer.bringToFront();
  const hasWave=()=>peer.locator(".voice-wave").evaluate(canvas=>{
    const pixels=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    return pixels.some((value,index)=>index%4===3 && value>0 &&
      Math.abs(Math.floor(index/(4*canvas.width))-canvas.height/2)>2);
  });
  await click(peer,"Ouvir tom.wav");
  await peer.locator("audio").evaluate(node=>node.play());
  await expect.poll(hasWave).toBe(true);
  await click(peer,"Fechar prévia");
  await peer.emulateMedia({reducedMotion:"reduce"});
  await click(peer,"Ouvir tom.wav");
  await peer.locator("audio").evaluate(node=>node.play());
  await expect.poll(()=>peer.locator("audio").evaluate(el=>el.currentTime)).toBeGreaterThan(0.2);
  expect(await hasWave()).toBe(false);
});
