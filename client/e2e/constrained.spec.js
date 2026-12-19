import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";

test.use({viewport:{width:320,height:640},hasTouch:true,reducedMotion:"reduce"});

test("CPU limitada, tela pequena e desconexão preservam rascunho de notas",async({page,request,context},info)=>{
  test.setTimeout(60000);
  const username="small"+randomUUID().slice(0,7);
  const signup=await request.post("/api/auth/register",{data:{
    username,name:username,email:username+"@example.org",password:randomUUID()
  }});
  expect(signup.status()).toBe(201);
  const {token}=await signup.json();
  const client=await context.newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate",{rate:4});
  await page.addInitScript(token=>{
    localStorage.setItem("datatree_token",token);
    localStorage.setItem("dt_save_data","1");
  },token);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.name));
  const started=performance.now();
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Seu feed",exact:true})).toBeVisible({timeout:15000});
  const feedMs=Math.round(performance.now()-started);
  const menu=page.getByRole("complementary").first();
  await menu.getByRole("button",{name:"Mensagens",exact:true}).tap();
  await page.getByRole("button",{name:"Minhas notas",exact:true}).tap();
  const input=page.getByRole("textbox",{name:"Escreva uma mensagem"});
  const draft="Nota privada de teste";
  await input.fill(draft);
  await context.setOffline(true);
  const warning=page.locator(".offline-notice");
  await expect(warning).toContainText("Sem conexão");
  await expect(input).toHaveValue(draft);
  await context.setOffline(false);
  await expect(warning).not.toContainText("Sem conexão");
  await expect(input).toHaveValue(draft);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  await input.press("Enter");
  await expect(page.getByRole("region",{name:"Histórico da conversa"}).getByText(draft,{exact:true})).toBeVisible({timeout:10000});
  await expect(input).toHaveValue("");
  expect(errors).toEqual([]);
  const result={feedMs,elapsedMs:Math.round(performance.now()-started),cpuSlowdown:4,viewport:"320x640"};
  await info.attach("medidas",{body:JSON.stringify(result),contentType:"application/json"});
  console.log("Medição de navegador",JSON.stringify(result));
});
