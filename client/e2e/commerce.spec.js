import {test as base,expect} from "@playwright/test";
import {fork} from "node:child_process";
import {once} from "node:events";
import {readFile} from "node:fs/promises";
import {account} from "./fixtures.js";

const test=base.extend({
  mode:["commerce",{option:true}],
  lab:async({playwright,mode},use)=>{
    const child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),[mode],{
      env:{NODE_ENV:"test",PATH:process.env.PATH, ...(process.platform==="win32" ?
        {SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP} : {})},
      execArgv:[]
    });
    const exit=once(child,"exit");
    let request;
    try {
      const [origin]=await Promise.race([once(child,"message"),exit]);
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      request=await playwright.request.newContext({baseURL:origin});
      const owner=await account(request), member=await account(request);
      const open=async(page,person,id)=>{
        await page.addInitScript(({token,origin})=>{
          if (location.origin===origin) localStorage.setItem("datatree_token",token);
        },{token:person.token,origin});
        await page.goto(origin+"/?space="+id);
      };
      const panel=async person=>(await request.get("/api/spaces/account",{headers:person.headers})).json();
      const settle=async()=>{
        const result=once(child,"message");
        child.send("settle");
        expect(await result).toEqual(["settled"]);
      };
      await use({request,owner,member,open,panel,origin,settle});
    } finally {
      await request?.dispose();
      if(child.connected) child.disconnect();
      await exit;
    }
  }
});

const click=(page,name)=>page.getByRole("button",{name,exact:true}).click();
test("cotas de teste são privadas, persistem e voltam ao plano gratuito",async({page,lab})=>{
  const {owner,member,open,panel}=lab;
  await open(page,owner,"account");
  const heading=name=>page.getByRole("heading",{name,exact:true});
  await expect(heading("Gratuito · 1 GiB")).toBeVisible();
  for(const [plan,extraGiB,total,title] of [
    ["plus",5,15,"DataTree Plus"],["business",20,70,"Empresarial"],["free",0,1,"Gratuito"]
  ]){
    await page.getByRole("combobox",{name:"Plano",exact:true}).selectOption(plan);
    await page.getByLabel("Armazenamento adicional").selectOption(String(extraGiB));
    await click(page,"Aplicar cota de teste");
    const name=title+" · "+total+" GiB";
    await expect(heading(name)).toBeVisible();
    expect(await panel(owner)).toMatchObject({plan,extraGiB,limit:total*1024**3});
    expect(await panel(member)).toMatchObject({plan:"free",extraGiB:0,limit:1024**3});
    await page.reload();
    await expect(heading(name)).toBeVisible();
  }
});

test("canal de criador aplica preço de teste, entrega conteúdo e revoga no cancelamento",async({page,context,lab})=>{
  const {owner,member,open,panel,request}=lab;
  await open(page,owner,"account");
  await click(page,"Participar do programa");
  await expect(page.getByText("Sair do programa")).toBeVisible();
  await click(page,"Criar");
  await page.locator(".space-hub select[name=kind]").selectOption("channel");
  await page.locator(".space-hub input[name=name]").fill("Estúdio privado");
  await page.getByLabel(/Público para a comunidade/).check();
  await click(page,"Criar espaço");
  const id=(await page.getByRole("link",{name:"Link do espaço"}).getAttribute("href")).split("=")[1];
  await page.getByText(/Preço de teste por 30 dias/).click();
  await page.getByLabel("Valor simulado em reais").fill("12.50");
  await click(page,"Salvar preço de teste");
  await expect(page.getByText(/Preço de teste por 30 dias/)).toContainText("12,50");
  await page.locator(".space-hub select[name=kind]:visible").selectOption("premium");
  await page.locator(".space-hub textarea[name=text]").fill("Aula exclusiva de fotografia");
  await click(page,"Publicar no espaço");
  await expect(page.getByText("Aula exclusiva de fotografia")).toBeVisible();
  // A separate browser context prevents localStorage sharing between accounts.
  const guest=await context.browser().newPage();
  try {
    await open(guest,member,id);
    await click(guest,"Participar");
    const text=guest.getByText("Aula exclusiva de fotografia");
    await expect(guest.getByText(/Valor simulado por 30 dias/)).toContainText("12,50");
    await expect(text).toHaveCount(0);
    await click(guest,"Assinar por 30 dias sem cobrança · teste");
    await expect(text).toBeVisible();
    await guest.reload();
    await expect(text).toBeVisible();
    expect((await panel(owner)).stats).toMatchObject({spaces:1,testSubscriptions:1,testSubscriptionCents:1250});
    await click(page,"Meu painel");
    const channels=page.getByRole("region",{name:"Assinaturas de teste por canal"});
    await expect(channels.getByRole("button",{name:/Estúdio privado/})).toContainText("12,50");
    await click(guest,"Meu painel");
    const passes=guest.getByRole("region",{name:"Minhas assinaturas de teste"});
    const pass=passes.getByRole("button",{name:/Estúdio privado/});
    await expect(pass).toContainText("12,50");
    await pass.click();
    await expect(text).toBeVisible();
    await guest.getByRole("button",{name:/Cancelar assinatura de teste/}).click();
    await expect(text).toHaveCount(0);
    expect((await panel(owner)).stats.testSubscriptions).toBe(0);
    await click(guest,"Assinar por 30 dias sem cobrança · teste");
    await expect(text).toBeVisible();
    await click(guest,"Meu painel");
    await passes.getByRole("button",{name:"Cancelar assinatura de teste"}).click();
    await passes.getByRole("button",{name:"Manter assinatura"}).click();
    expect((await panel(owner)).stats.testSubscriptions).toBe(1);
    await passes.getByRole("button",{name:"Cancelar assinatura de teste"}).click();
    await passes.getByRole("button",{name:"Confirmar cancelamento"}).click();
    await expect(passes).toHaveCount(0);
    expect((await panel(owner)).stats.testSubscriptions).toBe(0);
    await expect(guest.getByText("Painel de criadores")).toBeVisible();
    const result=await request.get("/api/spaces/"+id,{headers:member.headers});
    expect((await result.json()).entries).toEqual([]);
  } finally {await guest.close();}
});

test("loja entrega o original privado só após pedido local e revoga a licença",async({page,lab})=>{
  const {owner,member,open,request,panel}=lab;
  const {headers}=owner;
  const content="Livro particular para entrega";
  const upload=await request.post("/api/files/upload",{headers,multipart:{
    file:{name:"livro.txt",mimeType:"text/plain",buffer:Buffer.from(content)},visibility:"private"}});
  expect(upload.status()).toBe(201);
  const file=await upload.json();
  await open(page,owner,"new");
  await page.locator(".space-hub select[name=kind]").selectOption("store");
  await page.locator(".space-hub input[name=name]").fill("Livraria");
  await page.getByLabel(/Público para a comunidade/).check();
  await click(page,"Criar espaço");
  const id=(await page.getByRole("link",{name:"Link do espaço"}).getAttribute("href")).split("=")[1];
  await page.locator(".space-hub select[name=kind]:visible").selectOption("product");
  await page.locator(".space-hub textarea[name=text]").fill("Livro de viagens");
  await page.getByLabel("Preço em reais").fill("14.75");
  await page.getByLabel("Minha biblioteca").selectOption(file.id);
  await page.getByLabel(/Autorizo a entrega/).check();
  await page.getByLabel(/Divulgar este item/).check();
  await click(page,"Publicar no espaço");
  await expect(page.getByText("Livro de viagens")).toBeVisible();
  const entry=(await (await request.get("/api/spaces/"+id,{headers})).json()).entries[0];
  const path="/api/spaces/"+id+"/entries/"+entry.id;
  const download=()=>request.get(path+"/download",{headers:member.headers});
  const buyer=await page.context().browser().newPage();
  try {
    await open(buyer,member,id);
    await click(buyer,"Participar");
    const order=buyer.getByRole("button",{name:"Pedido de teste sem cobrança"});
    await expect(order).toBeVisible();
    expect((await download()).status()).toBe(404);
    await order.click();
    const fileReady=buyer.waitForEvent("download");
    await click(buyer,"Baixar livro.txt");
    const received=await fileReady;
    expect(await readFile(await received.path(),"utf8")).toBe(content);
    expect((await panel(owner)).stats.testOrders).toBe(1);
    expect((await request.delete(path,{headers})).ok()).toBe(true);
    expect((await download()).ok()).toBe(false);
    expect((await request.get(file.downloadUrl,{headers})).ok()).toBe(true);
  } finally {await buyer.close();}
});

test.describe("checkout de teste",()=>{
  test.use({mode:"checkout"});
  test("canal aguarda confirmação do servidor e preserva o pedido após recarregar",async({page,lab})=>{
    const {owner,member,open,panel,request,settle}=lab;
    const headers=owner.headers;
    const api="/api/spaces";
    expect((await request.put(api+"/account/creator",{headers})).ok()).toBeTruthy();
    const {id}=await (await request.post(api,{headers,data:{kind:"channel",name:"Clube",public:true}})).json();
    const base=api+"/"+id;
    expect((await request.put(base+"/subscription/price",{headers,data:{cents:2590}})).ok()).toBeTruthy();
    expect((await request.post(base+"/entries",{headers,data:{kind:"premium",text:"Aula reservada"}})).ok()).toBeTruthy();
    await open(page,member,id);
    await click(page,"Participar");
    await click(page,"Revisar assinatura de teste no Stripe");
    const text=page.getByText("Aula reservada");
    const link=page.getByRole("link",{name:/Abrir Stripe/});
    await expect(page.getByText(/Acesso de teste ao canal/)).toContainText("25,90");
    await expect(link).toHaveCount(0);
    await click(page,"Gerar link no Stripe de teste");
    await expect(link).toHaveAttribute("href",/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_/);
    await page.reload();
    await click(page,"Verificar pagamento de teste");
    await expect(link).toBeVisible();
    await expect(text).toHaveCount(0);
    expect((await panel(owner)).stats.testSubscriptions).toBe(0);
    await settle();
    await click(page,"Verificar pagamento de teste");
    await expect(text).toBeVisible();
    await page.reload();
    await expect(text).toBeVisible();
    expect((await panel(owner)).stats.testSubscriptionCents).toBe(2590);
    await page.getByRole("button",{name:/Cancelar assinatura de teste/}).click();
    await expect(text).toHaveCount(0);
    expect((await panel(owner)).stats.testSubscriptions).toBe(0);
  });
});
