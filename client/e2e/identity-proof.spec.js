// Only the test runner has the temporary private key. No external IdP is contacted.
import { test, expect, request } from "@playwright/test";
import { fork } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { account } from "./fixtures.js";

const jwt=createRequire(new URL("../../server/package.json",import.meta.url))("jsonwebtoken");

test("comprovante assinado protege perfil, cartão e localização sem exibir a idade",async({page})=>{
  const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
  const child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),["identity"],{
    execArgv:[],env:{NODE_ENV:"test",PATH:process.env.PATH,
      IDENTITY_PUBLIC_KEY:publicKey.export({type:"spki",format:"pem"}),
      ...(process.platform==="win32"?{SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP}:{})},
  });
  const exit=once(child,"exit");
  let api;
  try {
    const [origin]=await Promise.race([once(child,"message"),exit]);
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    api=await request.newContext({baseURL:origin});
    const {token,user,headers}=await account(api);
    const card={title:"Perfil",description:"",theme:"claro",published:true,
      links:[{label:"Site",url:"https://example.org/",icon:"link"}]};
    expect((await api.put("/api/me/card",{headers,data:card})).ok()).toBe(true);
    await page.addInitScript(token=>localStorage.setItem("datatree_token",token),token);
    await page.goto(origin);
    const click=name=>page.getByRole("button",{name,exact:true}).click();
    await click("Meu perfil");
    await page.getByText("Verificação de identidade",{exact:true}).click();
    await page.getByLabel(/Autorizo o uso/).check();
    const age=page.getByLabel(/Também autorizo/);
    await expect(age).not.toBeChecked();
    await age.check();
    await expect(page.getByText(/Remover o selo não desativa/)).toBeVisible();
    await click("Gerar código de verificação");
    const url=new URL(await page.getByRole("link",{name:/Validar nome em/}).getAttribute("href"));
    expect(url.origin).toBe("https://verify.example.test");
    expect(url.searchParams.get("age_band")).toBe("under_18");
    const proof=jwt.sign({name:user.name,nonce:url.searchParams.get("nonce"),identity_verified:true,under_18:true},
      privateKey,{issuer:url.origin,audience:"datatree-profile",algorithm:"RS256",expiresIn:300});
    await page.getByLabel(/Comprovante assinado/).fill(proof);
    await click("Confirmar verificação");
    await expect(page.getByText(/Nome verificado. A proteção para menores/)).toBeVisible();
    await expect(page.getByRole("button",{name:"Compartilhar perfil"})).toHaveCount(0);
    expect((await api.get("/api/public/cards/"+user.username)).status()).toBe(404);
    await click("Remover verificação");
    await expect(page.getByText("Verificação removida.")).toBeVisible();
    await click("Editar perfil");
    await expect(page.getByLabel("Proteção por faixa etária")).toHaveValue("minor");
    await expect(page.getByLabel("Mostrar no mapa")).toBeDisabled();
    expect((await (await api.get("/api/me",{headers})).json()).identity.verified).toBe(false);
  } finally {
    await api?.dispose();
    if(child.connected) child.disconnect();
    await exit;
  }
});
