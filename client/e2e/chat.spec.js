import {pinName} from "../src/chat-keys.js";
import {sharp} from "../../server/test-helpers/media.js";
import {tone} from "./fixtures.js";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("conversa em dois dispositivos, autorização, mídia única e texto protegido",async ({page,browser,request,baseURL}) => {
  test.setTimeout(90000);
  async function register() {
    const username="chat"+randomUUID().slice(0,8);
    const response=await request.post("/api/auth/register",{data:{
      name:username,username,email:username+"@example.org",password:randomUUID(),
    }});
    expect(response.status()).toBe(201);
    return response.json();
  }
  const a=await register(), b=await register();
  const mobile=await browser.newPage({baseURL,viewport:{width:360,height:800}});
  const button=(p,name) => p.getByRole("button",{name,exact:true});
  async function open(p,from,to) {
    await p.goto("/");
    await p.evaluate((token) => localStorage.setItem("datatree_token",token),from.token);
    await p.goto("/?profile="+to.user.username);
    await button(p,"Enviar mensagem").click();
  }
  const options=async (p) => {
    await button(p,"Opções da conversa").click();
    await button(p,"Escrever texto protegido").click();
    return p.getByRole("dialog",{name:/OpenPGP/});
  };
  const passphrase=randomUUID();
  async function setup(p) {
    const panel=await options(p);
    await panel.getByLabel("Frase secreta da chave").fill(passphrase);
    await button(panel,"Criar e publicar chave pública").click();
    const code=await panel.locator("code").innerText();
    await button(panel,"Fechar e bloquear").click();
    return code;
  }
  async function trust(panel,code) {
    await panel.getByLabel("Frase secreta da chave").fill(passphrase);
    await button(panel,"Desbloquear nesta janela").click();
    await panel.getByLabel(/Peça a @/).fill(code);
    await panel.getByRole("button",{name:/Confirmar chave/}).click();
  }
  try {
    await request.patch("/api/me/message-privacy",{headers:{Authorization:"Bearer "+b.token},data:{policy:"requests"}});
    await open(page,a,b);
    await button(page,"Solicitar conversa").click();
    await open(mobile,b,a);
    await mobile.getByText(/Solicitações de mensagens/).click();
    await button(mobile,"Aceitar").click();
    const arrival=mobile.locator("[data-chat-arrival]");
    await expect(mobile.getByRole("region",{name:"Histórico da conversa"})).toHaveAttribute("aria-busy","false");
    await expect(arrival).toBeEmpty();
    const cdp=await mobile.context().newCDPSession(mobile);
    await cdp.send("Accessibility.enable");
    await mobile.getByLabel("Escreva uma mensagem").focus();
    await page.getByLabel("Escreva uma mensagem").fill("Primeiro contato");
    await button(page,"Enviar").click();
    await expect(mobile.locator(".chat-messages").getByText("Primeiro contato",{exact:true})).toBeVisible();
    await expect(arrival).toHaveText("Nova mensagem nesta conversa.");
    await expect(page.locator("[data-chat-arrival]")).toBeEmpty();
    await expect(mobile.getByLabel("Escreva uma mensagem")).toBeFocused();
    await expect(mobile.getByRole("group",{name:a.user.name,exact:true}).getByText("Primeiro contato")).toBeVisible();
    const {nodes}=await cdp.send("Accessibility.getFullAXTree");
    const notice=nodes.find(node=>node.role.value==="StaticText" && node.name?.value==="Nova mensagem nesta conversa.");
    const byId=new Map(nodes.map(node=>[node.nodeId,node]));
    let region=notice;
    while(region && region.role.value!=="status") region=byId.get(region.parentId);
    expect(region?.properties).toEqual(expect.arrayContaining([
      expect.objectContaining({name:"live",value:expect.objectContaining({value:"polite"})}),
      expect.objectContaining({name:"atomic",value:expect.objectContaining({value:true})})
    ]));
    await cdp.detach();
    await button(mobile,"Opções da conversa").click();
    await button(mobile,"Silenciar avisos").click();
    await expect(button(mobile,"Reativar avisos")).toBeEnabled();
    await button(mobile.getByRole("dialog"),"Fechar").click();
    await expect(arrival).toBeEmpty();
    await button(page,"Opções da mensagem").click();
    await page.getByText("Editar texto",{exact:true}).click();
    await page.getByLabel("Novo texto").fill("Contato confirmado");
    await button(page,"Salvar texto").click();
    await expect(mobile.locator(".chat-messages").getByText("Contato confirmado",{exact:true})).toBeVisible({timeout:15000});
    await button(page,"Anexar arquivo").click();
    await page.getByText("Criar figurinha").click();
    await page.getByLabel("Frase da figurinha").fill("DataTree");
    await button(page,"Usar figurinha").click();
    await button(page,"Enviar").click();
    await expect(mobile.getByAltText("Figurinha")).toBeVisible();
    await expect(arrival).toBeEmpty();
    await button(mobile,"Opções da conversa").click();
    await button(mobile,"Reativar avisos").click();
    await expect(button(mobile,"Silenciar avisos")).toBeEnabled();
    await button(mobile.getByRole("dialog"),"Fechar").click();
    await button(page,"Câmera e galeria").click();
    const png=await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
    await page.getByLabel("Escolher da galeria").setInputFiles({name:"foto.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
    await page.getByLabel("Visualização única").check();
    await button(page,"Enviar uma vez").click();
    await mobile.getByRole("button",{name:/Abrir foto uma vez/}).click();
    await button(mobile,"Abrir agora").click();
    await expect(mobile.getByRole("dialog").getByAltText("Foto")).toBeVisible();
    await button(mobile.getByRole("dialog"),"Fechar").click();
    await expect(mobile.getByText("Mídia aberta",{exact:true})).toBeVisible();
    const fpA=await setup(page),fpB=await setup(mobile);
    const compose=await options(page);
    await trust(compose,fpB);
    await compose.getByLabel("Texto protegido",{exact:true}).fill("Texto criptografado na sessão");
    const confidential=Buffer.from("Nota confidencial com acentuação");
    await compose.getByLabel("Anexo protegido opcional").setInputFiles({
      name:"memo.txt",mimeType:"text/plain",buffer:confidential,
    });
    await button(compose,"Assinar, criptografar e enviar").click();
    await button(mobile,"Abrir texto protegido").click();
    const viewer=mobile.getByRole("dialog",{name:/OpenPGP/});
    await trust(viewer,fpA);
    await button(viewer,"Verificar assinatura e abrir").click();
    await expect(viewer.getByText("Texto criptografado na sessão")).toBeVisible();
    const pending=mobile.waitForEvent("download");
    await button(viewer,"Verificar e salvar anexo").click();
    const download=await pending;
    expect(download.suggestedFilename()).toBe("memo.txt");
    const chunks=[];
    for await(const chunk of await download.createReadStream()) chunks.push(chunk);
    expect(Buffer.concat(chunks)).toEqual(confidential);
    await button(viewer,"Fechar e bloquear").click();
    await expect(mobile.getByText("Texto criptografado na sessão")).toHaveCount(0);
    const second=await options(page);
    const unlock=async panel=>{
      await panel.getByLabel("Frase secreta da chave").fill(passphrase);
      await button(panel,"Desbloquear nesta janela").click();
    };
    await unlock(second);
    const voice=tone();
    await second.getByLabel("Anexo protegido opcional").setInputFiles({name:"fala.wav",mimeType:"audio/wav",buffer:voice});
    await button(second,"Assinar, criptografar e enviar").click();
    const protectedItems=button(mobile,"Abrir texto protegido");
    await expect(protectedItems).toHaveCount(2);
    await protectedItems.last().click();
    await unlock(viewer);
    await button(viewer,"Verificar assinatura e abrir").click();
    await expect(viewer.getByText(/fala\.wav/)).toBeVisible();
    const saving=mobile.waitForEvent("download");
    await button(viewer,"Verificar e salvar anexo").click();
    const received=await saving;
    expect(received.suggestedFilename()).toBe("fala.wav");
    const parts=[];
    for await(const chunk of await received.createReadStream()) parts.push(chunk);
    expect(Buffer.concat(parts).equals(voice)).toBe(true);
    await button(viewer,"Fechar e bloquear").click();
    for (const [format,name,total] of [["jpeg","foto.jpg",3],["png","outra.png",4]]) {
      const panel=await options(page);
      await unlock(panel);
      const pixels=sharp({create:{width:48,height:24,channels:3,background:"green"}});
      const picture=await pixels.toFormat(format).withExif({IFD0:{ImageDescription:"local privado"}}).toBuffer();
      expect((await sharp(picture).metadata()).exif).toBeTruthy();
      await panel.getByLabel("Anexo protegido opcional").setInputFiles({name,mimeType:"image/"+format,buffer:picture});
      await button(panel,"Assinar, criptografar e enviar").click();
      await expect(protectedItems).toHaveCount(total);
      await protectedItems.last().click();
      await unlock(viewer);
      await button(viewer,"Verificar assinatura e abrir").click();
      await expect(viewer.getByText(name,{exact:false})).toBeVisible();
      const saving=mobile.waitForEvent("download");
      await button(viewer,"Verificar e salvar anexo").click();
      const result=await saving;
      expect(result.suggestedFilename()).toBe(name);
      const parts=[];
      for await (const chunk of await result.createReadStream()) parts.push(chunk);
      const clean=sharp(Buffer.concat(parts));
      const info=await clean.metadata();
      expect(info).toMatchObject({width:48,height:24,format});
      expect(info.exif).toBeUndefined();
      const [r,g,b]=await clean.raw().toBuffer();
      expect(Math.abs(g-128)).toBeLessThan(5);
      expect(r+b).toBeLessThan(8);
      await button(viewer,"Fechar e bloquear").click();
    }
    const editing=await options(page);
    await unlock(editing);
    const draft="Texto protegido";
    await editing.getByLabel(draft,{exact:true}).fill(draft);
    const otherTab=await page.context().newPage();
    try {
      await otherTab.goto(baseURL+"/api/health");
      await otherTab.evaluate(()=>localStorage.setItem("datatree_language","en"));
      await expect(editing.getByRole("textbox",{name:"Protected text",exact:true})).toHaveValue(draft);
      await expect(button(editing,"Sign, encrypt and send")).toBeEnabled();
      await button(editing,"Close and lock").click();
      await button(page,"Conversation options").click();
      await button(page,"Write protected text").click();
      await expect(editing.getByLabel("Key passphrase")).toHaveValue("");
      await expect(editing.getByRole("textbox",{name:"Protected text",exact:true})).toHaveCount(0);
      await editing.getByLabel("Key passphrase").fill(passphrase);
      await button(editing,"Unlock in this window").click();
      await expect(editing.getByRole("textbox",{name:"Protected text",exact:true})).toHaveValue("");
      await otherTab.evaluate(key=>localStorage.removeItem(key),pinName(a.user.id,b.user.id));
      await expect(editing).toHaveCount(0);
      await button(page,"Conversation options").click();
      await button(page,"Write protected text").click();
      await editing.getByLabel("Key passphrase").fill(passphrase);
      await button(editing,"Unlock in this window").click();
      await expect(editing.getByLabel(/Ask @/)).toHaveValue("");
      await expect(button(editing,"Sign, encrypt and send")).toHaveCount(0);
      await button(editing,"Close and lock").click();
      await button(page,"Search conversation").click();
      const search=page.getByRole("dialog",{name:"Search conversation"});
      await search.getByLabel("Word or phrase").fill("Contato");
      await button(search,"Search").click();
      await expect(search.getByRole("list",{name:"Results for Contato"})).toContainText("Contato confirmado");
      await button(search,"Close").click();
      await button(page,"Conversation options").click();
      await button(page,"Schedule message").click();
      await page.getByRole("textbox",{name:"Scheduled message",exact:true}).fill("Cancelar");
      await otherTab.evaluate(()=>localStorage.setItem("datatree_language","pt-BR"));
      await expect(page.getByRole("textbox",{name:"Mensagem agendada",exact:true})).toHaveValue("Cancelar");
      const when=await page.evaluate(()=>{
        const date=new Date(Date.now()+3600000);
        return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
      });
      await page.getByLabel("Data e hora locais").fill(when);
      await button(page,"Agendar").click();
      const dialog=page.getByRole("dialog");
      await expect(dialog.locator(".chat-sample")).toContainText("Cancelar");
      await button(dialog,"Fechar").click();
      await button(page,"Opções da conversa").click();
      await button(page,"Agendar mensagem").click();
      await expect(dialog.locator(".chat-sample")).toContainText("Cancelar");
      await expect(mobile.locator(".chat-messages").getByText("Cancelar",{exact:true})).toHaveCount(0);
      await button(dialog,"Cancelar agendamento").click();
      await expect(dialog.locator(".chat-sample")).toHaveCount(0);
      await button(dialog,"Fechar").click();
    } finally { await otherTab.close(); }
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  } finally { await mobile.close(); }
});
