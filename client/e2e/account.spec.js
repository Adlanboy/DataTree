import {test,expect} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {randomUUID} from "node:crypto";

test("acessibilidade do login e configurações, sessão em tela estreita e revogação",async({page,request})=>{
  const name="test"+randomUUID().slice(0,6),password=randomUUID();
  const register=await request.post("/api/auth/register",{data:{name,username:name,email:name+"@example.org",password}});
  const first=await register.json();
  const check=async()=>{
    const report=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
    expect.soft(report.violations.filter(v=>["critical","serious"].includes(v.impact)).map(v=>[v.id,v.nodes.slice(0,4).map(n=>n.target)])).toEqual([]);
  };
  await page.goto("/");
  await check();
  await page.getByPlaceholder("Email",{exact:true}).fill(first.user.email);
  await page.getByPlaceholder("Senha",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await page.getByRole("button",{name:"Configurações",exact:true}).click();
  await page.getByText("Segurança e dispositivos",{exact:true}).click();
  await page.getByRole("button",{name:"Encerrar sessão",exact:true}).click();
  await expect(page.getByText("Segurança atualizada.",{exact:true})).toBeVisible();
  expect((await request.get("/api/me",{headers:{Authorization:"Bearer "+first.token}})).status()).toBe(401);
  await page.getByRole("button",{name:"AMOLED",exact:true}).click();
  await expect(page.locator("html")).toHaveAttribute("data-amoled","true");
  await check();
  for (const width of [320,390,800,1280]) {
    await page.setViewportSize({width,height:800});
    expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  }
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("searchbox").first()).toBeFocused();
  await page.getByRole("button",{name:"ROOT AI",exact:true}).click();
  await expect(page.getByText("IA indisponível")).toBeVisible();
});

test("passkey com autenticador virtual residente, logout e novo login",async({page,request})=>{
  const client=await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,
    hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  const name="k"+randomUUID().slice(0,7),password=randomUUID();
  const account=await (await request.post("/api/auth/register",{data:{name,username:name,email:name+"@example.org",password}})).json();
  await page.goto("http://localhost:3197/");
  await page.evaluate(t=>localStorage.setItem("datatree_token",t),account.token);
  await page.reload();
  await page.getByRole("button",{name:"Configurações",exact:true}).click();
  await page.getByText("Segurança e dispositivos",{exact:true}).click();
  await page.getByLabel("Senha atual",{exact:true}).fill(password);
  await page.getByText("Adicionar chave de acesso",{exact:true}).click();
  await expect(page.getByText(/Remover chave de /)).toBeVisible({timeout:9000});
  await page.getByRole("button",{name:"Sair da conta",exact:true}).click();
  await page.getByText("Outras formas de acesso e ajuda").click();
  await page.getByRole("button",{name:"Usar chave de acesso",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Seu feed"})).toBeVisible();
});

test("referência da API carrega sob demanda, recupera queda e exporta o contrato autenticado",async({page,request})=>{
  page.setDefaultTimeout(7000);
  const {account}=await import("./fixtures.js");
  const {token}=await account(request);
  expect((await request.get("/api/openapi.json")).status()).toBe(401);
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),token);
  await page.setViewportSize({width:360,height:720});
  let requests=0;
  await page.route("**/api/openapi.json",route=>++requests===1?route.abort():route.continue());
  await page.goto("/");
  await page.getByRole("button",{name:"Mais",exact:true}).click();
  await page.getByRole("button",{name:"Configurações",exact:true}).click();
  await page.getByText("Segurança e dispositivos",{exact:true}).click();
  const panel=page.locator("details").filter({has:page.getByText("Referência da API",{exact:true})}).last();
  await expect(panel).toBeVisible();
  expect(requests).toBe(0);
  await page.getByText("Referência da API",{exact:true}).click();
  await panel.getByRole("button",{name:"Tentar novamente"}).click();
  await panel.getByRole("searchbox").fill("PUT /api/upload-parts");
  await panel.getByText("PUT /api/upload-parts/{key}/{offset}",{exact:true}).click();
  await expect(panel.locator("pre")).toContainText("application/octet-stream");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const download=page.waitForEvent("download");
  await panel.getByRole("button",{name:"Baixar OpenAPI completo"}).click();
  const file=await download;
  const {readFile}=await import("node:fs/promises");
  const raw=await readFile(await file.path(),"utf8");
  expect(raw.includes(token)).toBe(false);
  expect(JSON.parse(raw).paths["/api/auth/reset"].post.operationId).toBe("post_auth_reset");
});
