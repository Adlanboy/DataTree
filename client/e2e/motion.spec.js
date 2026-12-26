import {test,expect} from "@playwright/test";
import {account} from "./fixtures.js";

test("navegação vetorial e espera acessível respeitam movimento reduzido e conexão lenta",async({page,request})=>{
  const {token}=await account(request);
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  await page.emulateMedia({reducedMotion:"no-preference"});
  let resume;
  const gate=new Promise(resolve=>{resume=resolve;});
  const spaces=/\/assets\/Spaces-[^/]+\.js$/;
  await page.route(spaces,async route=>{await gate;await route.continue();});
  await page.goto("/");
  const nav=page.getByRole("navigation",{name:"Navegação principal"});
  const button=name=>nav.getByRole("button",{name,exact:true});
  await expect(button("Espaços")).toBeVisible();
  for(const link of await nav.getByRole("button").all()){
    await expect(link).toHaveAccessibleName(/.+/);
    await expect(link.locator("svg[aria-hidden=true]")).toHaveCount(1);
  }
  const press=async(name,reduced)=>{
    const target=button(name);
    await target.hover();
    await page.mouse.down();
    try {
      const pressed=()=>target.evaluate(el=>getComputedStyle(el).transform);
      if (reduced) expect(await pressed()).toBe("none");
      else await expect.poll(pressed).toContain("matrix(0.97");
    } finally {await page.mouse.up();}
  };
  try {
    await press("Espaços",false);
    const status=page.getByRole("status",{name:"Carregando"});
    await expect(status).toBeVisible();
    const animation=locator=>locator.evaluate(el=>getComputedStyle(el).animationName);
    const placeholder=status.locator("i").first();
    expect(await animation(placeholder)).toBe("dt-pulse");
    await page.emulateMedia({reducedMotion:"reduce"});
    await expect.poll(()=>animation(placeholder)).toBe("none");
    await expect(status).toContainText("O carregamento está demorando.");
  } finally {resume();}
  await expect(page.getByRole("button",{name:"Meu painel"})).toBeVisible();
  await expect(page.locator(".dt-skeleton")).toHaveCount(0);
  const panel=page.locator(".space-hub");
  await expect(panel).toHaveCSS("animation-name","none");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect(panel).toHaveCSS("animation-name","dt-arrive");
  await page.emulateMedia({reducedMotion:"reduce"});
  await press("Arquivos",true);
  await expect(button("Arquivos")).toHaveAttribute("aria-current","page");
});
