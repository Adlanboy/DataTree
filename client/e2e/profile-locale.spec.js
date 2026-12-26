import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account } from "./fixtures.js";

test("perfil em inglês preserva nome, bio e links que coincidem com rótulos", async ({page,request}) => {
  test.setTimeout(75000);
  await page.setViewportSize({width:320,height:640});
  async function audit(label) {
    await page.evaluate(()=>Promise.all(document.getAnimations()
      .filter(animation=>animation.effect.getTiming().iterations!==Infinity)
      .map(animation=>animation.finished.catch(()=>{}))));
    const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
    expect.soft(result.violations.map(v=>[v.id,v.nodes.map(n=>[n.target,n.failureSummary])]),label).toEqual([]);
    const overflow=await page.locator("html,[role=dialog]").evaluateAll(nodes=>
      nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect.soft(overflow,label).toEqual([]);
  }
  const {user,token,headers}=await account(request);
  await page.addInitScript(token=>{
    localStorage.setItem("datatree_token", token);
    localStorage.setItem("datatree_language","en");
  },token);
  await page.goto("/");
  await page.getByRole("button",{name:/Open my profile$/}).press("Enter");
  await page.getByRole("button",{name:"Edit profile",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Customize profile"});
  await expect(dialog.getByRole("checkbox",{name:"Public profile"})).toBeChecked();
  await audit("Edit profile");
  await dialog.getByLabel("Name",{exact:true}).fill("Meu perfil");
  await dialog.getByLabel("Bio",{exact:true}).fill("Editar perfil");
  await dialog.getByRole("button",{name:"Save profile"}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"Meu perfil",exact:true})).toBeVisible();
  expect(await (await request.get("/api/me",{headers})).json()).toMatchObject({name:"Meu perfil",bio:"Editar perfil"});
  await page.getByRole("button",{name:"View 0 followers"}).click();
  const network=page.getByRole("dialog",{name:"Profile network"});
  await expect(network.getByText("No visible profiles in this list.")).toBeVisible();
  await audit("Profile network");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"View 0 followers"})).toBeFocused();
  await page.getByRole("button",{name:"Share profile"}).click();
  const share=page.getByRole("dialog",{name:"Share profile"});
  const url=new URL(await share.getByLabel("Profile link").inputValue());
  expect(url.searchParams.get("profile")).toBe(user.username);
  await expect(share.getByRole("button",{name:"Send in chat"})).toBeVisible();
  await audit("Share profile");
  await share.getByRole("button",{name:"Close"}).click();
  await page.getByRole("button",{name:"Edit my link card"}).click();
  await page.getByLabel("Title",{exact:true}).fill("Meu cartão de links");
  await page.getByRole("button",{name:"Add link"}).click();
  await page.getByLabel("Link name 1").fill("Meu perfil");
  await page.getByLabel("Link address 1").fill("https://example.org/");
  await audit("Link card");
  await page.getByRole("button",{name:"Save card"}).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(await (await request.get("/api/me/card",{headers})).json()).toMatchObject({
    title:"Meu cartão de links", published:false, links:[{label:"Meu perfil",url:"https://example.org/"}],
  });
});
