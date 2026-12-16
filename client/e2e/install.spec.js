import {test,expect} from "@playwright/test";
import {account} from "./fixtures.js";

test("PWA mantém apenas recursos públicos no cache e recupera a navegação após desconexão",async({page,request,context})=>{
  const {token}=await account(request);
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  await page.goto("/");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await page.reload();
  await page.getByRole("button",{name:"Arquivos",exact:true}).first().click();
  await expect(page.getByText("Nenhum arquivo ainda. Envie o primeiro.")).toBeVisible();
  const items=await page.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>
    (await (await caches.open(key)).keys()).map(r=>r.url.slice(location.origin.length)))));
  expect(items.flat().sort()).toEqual(["/datatree-192.png","/datatree-512.png","/manifest.webmanifest",
    "/offline-reader.js","/offline-retry.js","/offline-store.js","/offline.html"]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading",{name:"Arquivos offline"})).toBeVisible();
  const manifest=await page.evaluate(async()=> (await fetch("/manifest.webmanifest")).json());
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) {
    const size=await page.evaluate(async src=>{
      const img=new Image(); img.src=src; await img.decode(); return img.width+"x"+img.height;
    },icon.src);
    expect(size).toBe(icon.sizes);
  }
  await context.setOffline(false);
  await page.locator("#retry-offline").click();
  await expect(page.getByRole("button",{name:"Arquivos",exact:true}).first()).toBeVisible();
});

test("módulo sob demanda pode falhar sem derrubar a navegação e volta ao recarregar",async({page,request})=>{
  const {token}=await account(request);
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  const chunk=/\/assets\/Spaces-[^/]+\.js$/;
  const requested=new Set();
  await page.route(chunk,route=>{requested.add(route.request().url());return route.abort();});
  await page.goto("/");
  const click=name=>page.getByRole("button",{name,exact:true}).first().click();
  await click("Arquivos");
  expect(requested.size).toBe(0);
  await click("Espaços");
  await expect(page.getByText(/Não foi possível abrir esta área/)).toBeVisible();
  expect(requested.size).toBe(1);
  await click("Arquivos");
  await expect(page.getByText("Nenhum arquivo ainda. Envie o primeiro.")).toBeVisible();
  await page.unroute(chunk);
  await click("Espaços");
  await click("Recarregar o DataTree");
  await click("Espaços");
  await expect(page.getByRole("button",{name:"Meu painel"})).toBeVisible();
});

test("estatísticas de alcance refletem a retirada do histórico sem expor nomes",async({page,request})=>{
  const {headers,token}=await account(request), visitor=await account(request);
  const post=await request.post("/api/posts",{headers,data:{content:"Roteiro de viagem"}});
  expect(post.status()).toBe(201);
  const {id}=await post.json();
  expect((await request.put("/api/posts/"+id+"/view",{headers:visitor.headers})).status()).toBe(204);
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  await page.goto("/?space=account");
  const reach=page.getByText("Contas alcançadas",{exact:true}).locator("..").locator("dd");
  await expect(reach).toHaveText("1");
  await expect(page.locator(".space-hub")).not.toContainText(visitor.user.username);
  expect((await request.delete("/api/me/post-history",{headers:visitor.headers})).status()).toBe(204);
  await page.reload();
  await expect(reach).toHaveText("0");
});
