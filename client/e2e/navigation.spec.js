import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

for (const theme of ["light", "dark", "amoled"]) {
  test("teclado, semântica e contraste nas áreas principais em 360px · " + theme, async ({page, request}) => {
    test.setTimeout(75000);
    const username = "acesso" + randomUUID().slice(0, 6);
    const signup = await request.post("/api/auth/register", {
      data: {name: username, username, email: username+"@example.org", password: randomUUID()},
    });
    expect(signup.status()).toBe(201);
    const {token} = await signup.json();
    const post = await request.post("/api/posts", {
      headers: {Authorization: "Bearer "+token},
      data: { content: "Publicação para leitura #DataTree" },
    });
    expect(post.status()).toBe(201);
    const file = await request.post("/api/files/upload", {
      headers: {Authorization: "Bearer "+token},
      multipart:{file:{name:"leitura.txt",mimeType:"text/plain",buffer:Buffer.from("Acesso")}},
    });
    expect(file.status()).toBe(201);
    await page.setViewportSize({width:360,height:780});
    await page.addInitScript(({token,theme})=>{
      localStorage.setItem("datatree_token", token);
      localStorage.setItem("datatree_theme", theme);
    },{token,theme});
    await page.goto("/");
    const own = page.getByRole("article").filter({hasText:username}).first();
    await expect(own.getByRole("button",{name:"Curtir",exact:true})).toHaveAccessibleDescription("Curtidas: 0");
    await expect(own.getByRole("button",{name:"Comentários (0)",exact:true})).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme",theme==="light"?"light":"dark");
    await expect(page.locator("html")).toHaveAttribute("data-amoled",String(theme==="amoled"));
    const nav = page.getByRole("complementary").first();
    const button = name=>nav.getByRole("button",{name,exact:true});
    const destinations = [
      ["Feed","Seu feed"], ["Mensagens","Mensagens"], ["Arquivos","Arquivos"],
      ["Espaços","Espaços"], ["Mapa","Pessoas por perto"], ["Meu perfil",username],
    ];
    for (const [name,heading] of destinations) {
      await test.step(name,async()=>{
        if (!await button(name).isVisible()) await button("Mais").press("Enter");
        await button(name).press("Enter");
        await expect(page.getByRole("heading",{level:1,name:heading,exact:true})).toBeVisible();
        await expect(page).toHaveTitle(name+" · DataTree");
        await expect(page.locator("#datatree-content")).toHaveAccessibleName(name);
        await expect.soft(page.locator("#datatree-content:focus, #datatree-content h1:focus"),name).toHaveCount(1);
        if (name === "Arquivos") await expect(page.getByText("leitura.txt",{exact:true}).first()).toBeVisible();
        if (name === "Mensagens") {
          await page.getByRole("button",{name:"Minhas notas",exact:true}).press("Enter");
          await expect(page.getByRole("textbox",{name:"Escreva uma mensagem"})).toBeVisible();
        }
        if (name === "Espaços") {
          await page.getByRole("button",{name:"Criar",exact:true}).press("Enter");
          await page.locator(".space-hub").getByLabel("Nome",{exact:true}).fill("Grupo de leitura");
          await page.getByRole("button",{name:"Criar espaço",exact:true}).press("Enter");
          await expect(page.getByRole("link",{name:"Link do espaço"})).toBeVisible();
        }
        // Wait for entrance animations, never for a looping loading indicator.
        await page.evaluate(()=>Promise.all(document.getAnimations()
          .filter(animation=>animation.effect.getTiming().iterations!==Infinity)
          .map(animation=>animation.finished.catch(()=>{}))));
        const audit=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
        expect.soft(audit.violations.map(v=>[v.id,v.nodes.map(n=>[n.target,n.failureSummary])]),name).toEqual([]);
        expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth),name).toBeLessThanOrEqual(361);
      });
    }
  });
}
