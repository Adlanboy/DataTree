import { test, expect } from "@playwright/test";
import { account } from "./fixtures.js";

test("perfil em inglês preserva nome, bio e links que coincidem com rótulos", async ({page,request}) => {
  const {user,token,headers}=await account(request);
  await page.addInitScript(token=>{
    localStorage.setItem("datatree_token", token);
    localStorage.setItem("datatree_language","en");
  },token);
  await page.goto("/");
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("button",{name:"My profile",exact:true}).click();
  await page.getByRole("button",{name:"Edit profile",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Customize profile"});
  await expect(dialog.getByRole("checkbox",{name:"Public profile"})).toBeChecked();
  await dialog.getByLabel("Name",{exact:true}).fill("Meu perfil");
  await dialog.getByLabel("Bio",{exact:true}).fill("Editar perfil");
  await dialog.getByRole("button",{name:"Save profile"}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"Meu perfil",exact:true})).toBeVisible();
  expect(await (await request.get("/api/me",{headers})).json()).toMatchObject({name:"Meu perfil",bio:"Editar perfil"});
  await page.getByRole("button",{name:"View 0 followers"}).click();
  const network=page.getByRole("dialog",{name:"Profile network"});
  await expect(network.getByText("No visible profiles in this list.")).toBeVisible();
  await network.getByRole("button",{name:"Close"}).click();
  await page.getByRole("button",{name:"Share profile"}).click();
  const share=page.getByRole("dialog",{name:"Share profile"});
  const url=new URL(await share.getByLabel("Profile link").inputValue());
  expect(url.searchParams.get("profile")).toBe(user.username);
  await expect(share.getByRole("button",{name:"Send in chat"})).toBeVisible();
  await share.getByRole("button",{name:"Close"}).click();
  await page.getByRole("button",{name:"Edit my link card"}).click();
  await page.getByLabel("Title",{exact:true}).fill("Meu cartão de links");
  await page.getByRole("button",{name:"Add link"}).click();
  await page.getByLabel("Link name 1").fill("Meu perfil");
  await page.getByLabel("Link address 1").fill("https://example.org/");
  await page.getByRole("button",{name:"Save card"}).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(await (await request.get("/api/me/card",{headers})).json()).toMatchObject({
    title:"Meu cartão de links", published:false, links:[{label:"Meu perfil",url:"https://example.org/"}],
  });
});
