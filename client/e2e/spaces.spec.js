import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

async function setup({ browser, request, baseURL }) {
  const register = async () => {
    const username = "esp" + randomUUID().slice(0, 8);
    const response = await request.post("/api/auth/register", {
      data: { name: username, username, email: username + "@example.org", password: randomUUID() },
    });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const owner = await register();
  const member = await register();
  const login = async (tab, account, path) => {
    await tab.goto("/");
    await tab.evaluate((token) => localStorage.setItem("datatree_token", token), account.token);
    await tab.goto(path);
  };
  const mobile = await browser.newPage({ baseURL, viewport: { width: 360, height: 800 } });
  const submit = (tab, name) => tab.getByRole("button", { name, exact: true }).click();
  const input = (tab, label) => tab.locator(".space-hub").getByLabel(label, { exact: true });
  return { owner, member, login, mobile, submit, input };
}

test("grupo privado, convite, enquete e tarefa em duas sessões", async ({ page, browser, request, baseURL }) => {
  const { owner, member, login, mobile, submit, input } = await setup({ browser, request, baseURL });
  try {
    await login(page, owner, "/?space=new");
    await input(page, "Nome").fill("Produção de áudio");
    await submit(page, "Criar espaço");
    const link = page.getByRole("link", { name: "Link do espaço" });
    await expect(link).toBeVisible();
    const path = await link.getAttribute("href");
    await page.getByText(/Participantes ·/).click();
    await input(page, "Convidar por nome de usuário").fill(member.user.username);
    await submit(page, "Enviar convite");
    await expect(page.getByText("Convite enviado.")).toBeVisible();
    await page.locator(".space-hub select[name=kind]").selectOption("poll");
    await input(page, "Texto").fill("Qual dia?");
    await input(page, "Opções, uma por linha").fill("Terça\nQuinta");
    await submit(page, "Publicar no espaço");
    await expect(page.getByText("Qual dia?", { exact: true })).toBeVisible();

    await login(mobile, member, path);
    await expect(mobile.getByText("Qual dia?", { exact: true })).toHaveCount(0);
    await submit(mobile, "Aceitar convite");
    await submit(mobile, "Terça 0");
    await expect(mobile.getByRole("button", { name: "Terça 1" })).toHaveAttribute("aria-pressed", "true");
    await input(mobile, "Texto").fill("Editar o episódio");
    await submit(mobile, "Enviar ao grupo");
    await submit(mobile, "Criar tarefa");
    await input(mobile, "Texto").fill("Finalizar a edição");
    await submit(mobile, "Publicar no espaço");
    await submit(mobile, "Concluir");
    await expect(mobile.getByText("Concluída", { exact: true })).toBeVisible();
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

    await page.goto(path);
    await expect(page.getByText("Concluída", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Terça 1" })).toBeVisible();
  } finally { await mobile.close(); }
});

test("loja pública, diretório opcional, avaliação e indicações sem cobrança", async ({ page, browser, request, baseURL }) => {
  const { owner, member, login, mobile, submit, input } = await setup({ browser, request, baseURL });
  const store = "Estúdio " + owner.user.username;
  const service = "Mixagem " + owner.user.username;
  try {
    await login(page, owner, "/?space=new");
    await page.locator(".space-hub select[name=kind]").selectOption("store");
    await input(page, "Nome").fill(store);
    await input(page, "Descrição").fill("Produção musical");
    await page.getByLabel(/Público para a comunidade/).check();
    await page.getByLabel(/Permitir acesso ao nome/).check();
    await submit(page, "Criar espaço");
    await expect(page.getByText(store, { exact: true })).toBeVisible();
    const path = await page.getByRole("link", { name: "Link do espaço" }).getAttribute("href");
    const list = await (await request.get("/api/v1/spaces")).json();
    expect(list.items.some((item) => item.name === store)).toBeTruthy();
    await input(page, "Texto").fill(service);
    await input(page, "Preço em reais").fill("125");
    await page.getByLabel(/Divulgar este item/).check();
    await submit(page, "Publicar no espaço");
    await expect(page.getByText(service)).toBeVisible();

    await login(mobile, member, "/?space=new");
    await submit(mobile, "Catálogo");
    await mobile.getByText(service).click();
    await expect(mobile.getByText(store, { exact: true })).toBeVisible();
    await expect(mobile.getByText(/Pedido de teste/)).toHaveCount(0);
    await submit(mobile, "Participar");
    await mobile.getByLabel(/Avaliar serviço como participante/).selectOption("5");
    await expect(mobile.getByText(/5.0 de 5/)).toBeVisible();
    await page.goto(path);
    await expect(page.getByText(/5.0 de 5/)).toBeVisible();
    await submit(mobile, "Retirar avaliação");
    await expect(mobile.getByText(/5.0 de 5/)).toHaveCount(0);
    await submit(mobile, "Meu painel");
    await mobile.getByLabel(/Quem indicou/).fill(owner.user.username);
    await submit(mobile, "Registrar indicação");
    await expect(mobile.getByRole("button", { name: "Remover indicação" })).toBeVisible();
    await submit(page, "Meu painel");
    await expect(page.getByText("Indicações", { exact: true }).locator("..").filter({ has: page.locator("dd") })
      .locator("dd")).toHaveText("1");
    await submit(page, "Participar do programa");
    await submit(page,"Sair do programa");
    await expect(page.getByRole("button",{name:"Participar do programa"})).toBeVisible();
    await submit(mobile,"Remover indicação");
    await expect(mobile.getByRole("button",{name:"Registrar indicação"})).toBeVisible();
    await page.goto("/?space=account");
    await expect(page.getByText("Indicações",{exact:true}).locator("..").filter({has:page.locator("dd")})
      .locator("dd")).toHaveText("0");
  } finally { await mobile.close(); }
});

test("participante exporta a página da agenda em ordem de início, sem mensagens",async({page,request})=>{
  const {account}=await import("./fixtures.js");
  const {headers}=await account(request), viewer=await account(request);
  const group=await request.post("/api/spaces",{headers,data:{name:"Cineclube",kind:"community",public:true}});
  expect(group.status()).toBe(201);
  const {id}=await group.json();
  const add=async data=>{
    const r=await request.post("/api/spaces/"+id+"/entries",{headers,data});
    expect(r.status()).toBe(201);
  };
  for(const day of [12,13,11]) await add({kind:"event",text:"Dia "+day,sharePublicly:true,startsAt:"2099-04-"+day+"T12:00:00Z"});
  await add({kind:"message",text:"Conteúdo interno"});
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),viewer.token);
  await page.goto("/?space="+id);
  const response=page.waitForResponse(r=>r.url().includes("kind=event"));
  await page.getByLabel("Ver no espaço").selectOption("event");
  expect((await response).ok()).toBe(true);
  const link=page.getByRole("link",{name:"Exportar eventos desta página"});
  await expect.poll(async()=>decodeURIComponent(await link.getAttribute("href")).match(/SUMMARY:.+/g))
    .toEqual(["SUMMARY:Dia 11","SUMMARY:Dia 12","SUMMARY:Dia 13"]);
  const download=page.waitForEvent("download");
  await link.click();
  const file=await download;
  expect(file.suggestedFilename()).toBe("agenda.ics");
  const calendar=await (await import("node:fs/promises")).readFile(await file.path(),"utf8");
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  expect(calendar).not.toContain("Conteúdo interno");
});

test("perfil de equipe exige consentimento e preserva a edição exclusiva do proprietário",async({page,request,browser,baseURL})=>{
  const {owner,member,login,mobile,submit,input}=await setup({browser,request,baseURL});
  try {
    await login(page,owner,"/?space=new");
    await page.locator(".space-hub select[name=kind]").selectOption("team");
    await input(page,"Nome").fill("Equipe de tradução");
    await input(page,"Descrição").fill("Revisão de legendas");
    await submit(page,"Criar espaço");
    const path=await page.getByRole("link",{name:"Link do espaço"}).getAttribute("href");
    const url="/api/spaces/"+path.split("=")[1];
    const headers={Authorization:"Bearer "+member.token};
    expect((await request.get(url,{headers})).status()).toBe(404);
    await page.getByText(/Participantes ·/).click();
    await input(page,"Convidar por nome de usuário").fill(member.user.username);
    await submit(page,"Enviar convite");
    await expect(page.getByText("Convite enviado.")).toBeVisible();
    await login(mobile,member,path);
    await submit(mobile,"Aceitar convite");
    await expect(mobile.getByText(/Participantes · 2/)).toBeVisible();
    expect((await request.patch(url,{headers,data:{name:"Não autorizado"}})).status()).toBe(403);
    await page.getByText("Editar perfil do espaço").click();
    await page.getByRole("textbox",{name:"Descrição",exact:true}).fill("Tradução e acessibilidade");
    await submit(page,"Salvar perfil");
    await expect(page.locator(".space-hub p").filter({hasText:"Tradução e acessibilidade"})).toBeVisible();
    await mobile.reload();
    await expect(mobile.getByText("Tradução e acessibilidade",{exact:true})).toBeVisible();
    await expect(mobile.getByText("Editar perfil do espaço")).toHaveCount(0);
  } finally {await mobile.close();}
});
