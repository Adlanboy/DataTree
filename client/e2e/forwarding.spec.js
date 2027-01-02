import {randomUUID} from "node:crypto";
import {test,expect} from "@playwright/test";

test("documento encaminhado pelo titular chega a outro contato e pode ser denunciado",async({page,request})=>{
  const register=async()=>{
    const username="docs"+randomUUID().slice(0,8);
    const response=await request.post("/api/auth/register",{data:{
      username,name:username,email:username+"@example.org",password:randomUUID()
    }});
    expect(response.status()).toBe(201);
    return response.json();
  };
  const [owner,first,last]=await Promise.all([register(),register(),register()]);
  const button=name=>page.getByRole("button",{name,exact:true});
  const open=async(from,to)=>{
    await page.goto("/");
    await page.evaluate(token=>localStorage.setItem("datatree_token",token),from.token);
    await page.goto("/?profile="+to.user.username);
    await button("Enviar mensagem").click();
  };
  expect((await request.post("/api/messages",{headers:{Authorization:"Bearer "+last.token},
    data:{text:"Pode mandar",to:owner.user.id}})).status()).toBe(201);
  await open(owner,first);
  await button("Anexar arquivo").click();
  await page.getByLabel("Escolher arquivo do aparelho").setInputFiles({
    name:"pauta.txt",mimeType:"text/plain",buffer:Buffer.from("Conteúdo do documento")});
  await page.getByLabel("Escreva uma mensagem").fill("Texto de apoio");
  await button("Enviar").click();
  await button("Opções da mensagem").click();
  await page.getByText("Encaminhar mensagem",{exact:true}).click();
  const include=page.getByLabel(/Compartilhar também pauta.txt/);
  await expect(include).not.toBeChecked();
  await include.check();
  await page.getByLabel("Destinatário",{exact:true}).selectOption(last.user.id);
  await button("Encaminhar").click();
  await expect(page.getByText("Mensagem encaminhada.",{exact:true})).toBeVisible();
  await open(last,owner);
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:/Baixar pauta.txt/}).click();
  expect((await download).suggestedFilename()).toBe("pauta.txt");
  await page.locator(".chat-messages").getByRole("button",{name:"Opções da mensagem"}).last().click();
  await expect(page.getByText("Encaminhar mensagem",{exact:true})).toHaveCount(0);
  await page.getByText("Denunciar mensagem",{exact:true}).click();
  await page.getByLabel("Motivo da denúncia").fill("Registro sintético para revisão");
  await expect(page.getByLabel(/Compartilhar também os primeiros/)).not.toBeChecked();
  await button("Enviar denúncia").click();
  await expect(page.getByText("Denúncia enviada para revisão.",{exact:true})).toBeVisible();
});
