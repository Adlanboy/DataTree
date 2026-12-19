import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("a biblioteca abre uma cópia protegida sem conexão e permite apagá-la", async ({page,context,request}) => {
  const username = "local" + randomUUID().slice(0,8);
  const response = await request.post("/api/auth/register",{data:{
    username,name:username,email:username + "@example.org",password:randomUUID(),
  }});
  const {token}=await response.json();
  const upload = await request.post("/api/files/upload",{headers:{Authorization:"Bearer " + token},multipart:{
    file:{ name:"anotação.txt",mimeType:"text/plain",buffer:Buffer.from("texto particular") },
  }});
  expect(upload.status()).toBe(201);
  await page.goto("/");
  await page.evaluate(async (token) => {
    localStorage.setItem("datatree_token",token);
    await navigator.serviceWorker.ready;
  },token);
  await page.reload();
  await page.getByRole("button",{name:"Arquivos",exact:true}).first().click();
  await page.getByRole("button",{name:"Mais opções de anotação.txt"}).click();
  await page.getByText("Salvar neste dispositivo",{exact:true}).click();
  const phrase=randomUUID();
  await page.getByLabel("Frase offline",{exact:true}).fill(phrase);
  await page.getByLabel("Repetir frase offline").fill(phrase);
  await page.getByRole("button",{name:"Salvar cópia criptografada"}).click();
  await expect(page.getByText(/Cópia salva neste dispositivo/)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  const unlock = async (pass) => {
    await page.getByLabel("Nome de usuário").fill(username);
    await page.getByLabel("Frase offline",{exact:true}).fill(pass);
    await page.getByRole("button",{name:"Desbloquear arquivos"}).click();
  };
  await unlock(phrase+"!");
  await expect(page.getByRole("status")).toContainText("Nenhum arquivo");
  await unlock(phrase);
  await expect(page.getByText(/anotação.txt/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"Baixar"}).click();
  expect((await download).suggestedFilename()).toBe("anotação.txt");
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Remover cópia local"}).click();
  await unlock(phrase);
  await expect(page.getByRole("status")).toContainText("Nenhum arquivo");
});

test("a lista aberta sincroniza novos vídeos e reproduz por intervalos sem expor o token", async ({page,request}) => {
  const {mediaBytes} = await import("../../server/test-helpers/media.js");
  const username = "sync" + randomUUID().slice(0,8);
  const account = await request.post("/api/auth/register",{data:{
    username,name:username,email:username + "@example.org",password:randomUUID(),
  }});
  const {token}=await account.json();
  await page.goto("/");
  await page.evaluate((token) => localStorage.setItem("datatree_token",token),token);
  await page.reload();
  await page.getByRole("button",{name:"Arquivos",exact:true}).first().click();
  await expect(page.getByText("Nenhum arquivo ainda. Envie o primeiro.")).toBeVisible();
  const upload = await request.post("/api/files/upload",{headers:{Authorization:"Bearer " + token},multipart:{
    file:{name:"vídeo.webm",mimeType:"video/webm",buffer:mediaBytes["video/webm"]},
  }});
  expect(upload.status()).toBe(201);
  const {id} = await upload.json();
  const route = "/api/files/" + id + "/stream";
  const response = page.waitForResponse((res) => res.url().endsWith(route) && res.request().method() === "GET");
  await page.getByRole("button",{name:"Visualizar vídeo.webm"}).click({ timeout:10000 });
  const range = await response;
  expect(range.status()).toBe(206);
  const video = page.locator("video");
  await expect(video).toHaveAttribute("src",route);
  await expect.poll(() => video.evaluate((v)=>v.readyState)).toBeGreaterThan(0);
});
