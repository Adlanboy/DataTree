import { test, expect } from "@playwright/test";
import { account } from "./fixtures.js";

test("a proteção de menores mantém perfil privado, cartão fora do ar e região apagada", async ({ page, request }) => {
  const owner = await account(request);
  const { headers, user } = owner;
  const publicCard = "/api/public/cards/" + user.username;
  const card = { title:"Cartão pessoal", description:"", theme:"claro", published:true,
    links:[{ label:"Site", url:"https://example.org/", icon:"link" }] };
  expect((await request.put("/api/me/card", { headers, data:card })).ok()).toBe(true);
  expect((await request.get(publicCard)).status()).toBe(200);
  await page.addInitScript(token => localStorage.setItem("datatree_token",token), owner.token);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name:"Navegação principal" });
  await nav.getByRole("button", { name:"Meu perfil", exact:true }).click();
  const edit = page.getByRole("button", { name:"Editar perfil", exact:true });
  await edit.click();
  const age = page.getByRole("combobox", { name:"Proteção por faixa etária" });
  await age.selectOption("minor");
  const visibility = page.getByRole("checkbox", { name:"Perfil público" });
  await expect(visibility).not.toBeChecked();
  await expect(visibility).toBeDisabled();
  await expect(page.getByRole("checkbox", { name:"Mostrar no mapa" })).toBeDisabled();
  await expect(page.getByText(/o perfil ficará privado/)).toBeVisible();
  await page.getByRole("button", { name:"Salvar perfil" }).click();
  await expect(age).toHaveCount(0);
  expect((await request.get(publicCard)).status()).toBe(404);
  expect(await (await request.get("/api/me/card", {headers})).json()).toMatchObject({title:card.title,published:false});
  await page.reload();
  await nav.getByRole("button", { name:"Meu perfil", exact:true }).click();
  await edit.click();
  await expect(age).toHaveValue("minor");
  await expect(age).toBeDisabled();
  await expect(visibility).toBeDisabled();
  await page.getByRole("button", {name:"Cancelar",exact:true}).click();
  await page.getByRole("button", {name:"Configurações",exact:true}).first().click();
  await expect(page.getByRole("button", {name:"Tornar perfil público"})).toBeDisabled();
});
