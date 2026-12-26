import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";

test("índice de documento sobrevive à recarga e pode ser removido sem apagar o arquivo",async({page,request})=>{
  const username="idx"+randomUUID().slice(0,7);
  const signup=await request.post("/api/auth/register",{data:{name:username,username,email:username+"@example.org",password:randomUUID()}});
  const {token}=await signup.json();
  const headers={Authorization:"Bearer "+token};
  const content="Reunião com a equipe ROOT";
  const response=await request.post("/api/files/upload",{headers,multipart:{
    file:{name:"pauta.txt",mimeType:"text/plain",buffer:Buffer.from(content)}
  }});
  expect(response.status()).toBe(201);
  const file=await response.json();
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  const button=name=>page.getByRole("button",{name,exact:true});
  async function open(){
    await page.goto("/");
    await button("Arquivos").first().click();
    await page.getByRole("button",{name:"Mais opções de pauta.txt"}).click();
    await expect(button("Ler e indexar texto")).toBeVisible();
  }
  await open();
  await expect(button("Remover do índice")).toHaveCount(0);
  await button("Ler e indexar texto").click();
  await expect(page.getByText(content,{exact:true})).toBeVisible();
  await expect(button("Remover do índice")).toBeEnabled();
  await open();
  await page.getByText("Buscar nos documentos indexados",{exact:true}).click();
  await page.getByLabel("Texto no documento").fill("NIÃO com");
  await button("Pesquisar conteúdo").click();
  await expect(page.getByRole("dialog").getByRole("button",{name:"pauta.txt",exact:true})).toBeVisible();
  await button("Remover do índice").click();
  await expect(page.getByText("Texto removido do índice. O arquivo foi mantido.")).toBeVisible();
  await button("Pesquisar conteúdo").click();
  await expect(page.getByText("Nenhum resultado.",{exact:true})).toBeVisible();
  expect(await (await request.get(file.downloadUrl,{headers})).text()).toBe(content);
});
