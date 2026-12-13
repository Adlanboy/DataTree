import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test as base } from "@playwright/test";

const click=(p,name) => p.getByRole("button",{name,exact:true}).click();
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
  await expect(page.getByText(/Gravando · [1-9]/)).toBeVisible();
  await click(page,"Parar e revisar");
  await click(page,"1,5×");
  await expect(page.locator("audio")).toHaveJSProperty("playbackRate",1.5);
  await page.getByLabel("Visualização única").check();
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
  await expect(page.getByText(/Gravando · [1-9]/)).toBeVisible();
  await click(page,"Parar e revisar");
  await page.getByLabel("Visualização única").check();
  await click(page,"Enviar uma vez");
  await peer.getByRole("button",{name:/Abrir vídeo uma vez/}).click();
  await click(peer,"Abrir agora");
  await expect(peer.locator(".chat-studio video")).toHaveJSProperty("readyState",4);
  await click(peer.getByRole("dialog"),"Fechar");
});

test("videochamada e chamada de voz entre duas contas, com desligamento", async ({page,peer}) => {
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
  await click(page,"Silenciar microfone");
  await click(page,"Ativar microfone");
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
