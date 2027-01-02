import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("a biblioteca retoma o mesmo arquivo pelo último byte confirmado", async ({page,request}) => {
  const username = "envio" + randomUUID().slice(0,8);
  const account = await request.post("/api/auth/register",{data:{
    username,name:username,email:username + "@example.org",password:randomUUID(),
  }});
  const {token} = await account.json();
  const headers = {Authorization:"Bearer " + token};
  await page.goto("/");
  await page.evaluate(value => localStorage.setItem("datatree_token",value),token);
  await page.reload();
  await page.getByRole("button",{name:"Arquivos",exact:true}).first().click();
  await page.getByRole("button",{name:/Enviar arquivos/}).first().click();
  const modal = page.getByRole("dialog",{name:"Enviar arquivos"});
  const buffer = Buffer.alloc(1024**2 + 11,"x");
  await modal.getByLabel("Selecionar arquivos").setInputFiles({name:"pasta.txt",mimeType:"text/plain",buffer});
  const offsets = [];
  await page.route(/\/api\/upload-parts\/[a-f0-9]+\/\d+$/,async route => {
    const offset = Number(route.request().url().split("/").pop());
    offsets.push(offset);
    // Hold the real response until the pause is queued, even on loopback.
    const response = await route.fetch();
    if (offset === 0) await modal.getByRole("button",{name:"Pausar envio"}).click();
    await route.fulfill({response});
  });
  await modal.getByRole("button",{name:"Enviar arquivos"}).click();
  await expect(modal.getByText(/Envio pausado/)).toBeVisible();
  expect(await (await request.get("/api/files",{headers})).json()).toEqual([]);
  await modal.getByRole("button",{name:"Continuar envio"}).click();
  await expect(modal).not.toBeVisible();
  await expect(page.getByRole("button",{name:"Mais opções de pasta.txt"})).toBeVisible();
  expect(offsets).toEqual([0, 1024**2]);
  const files = await (await request.get("/api/files",{headers})).json();
  expect(files).toHaveLength(1);
  const contents = await request.get(files[0].downloadUrl,{headers});
  expect((await contents.body()).equals(buffer)).toBe(true);
});
