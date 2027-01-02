import { test, expect } from "@playwright/test";
import { account } from "./fixtures.js";

test("trocar o idioma em outra aba preserva o comentário em edição e os textos salvos", async ({ page, context, request }) => {
  const { token, user } = await account(request);
  await context.addInitScript(token => localStorage.setItem("datatree_token", token), token);
  await page.goto("/");
  const settings = await context.newPage();
  await settings.goto("/");
  await settings.getByRole("button", { name: "Configurações", exact: true }).click();
  await settings.getByLabel("Idioma").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // Personal content intentionally matches interface labels in the translation dictionary.
  await page.getByPlaceholder("Share something with your network…").fill("Salvar publicação");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  const article = page.locator("article.post").filter({ hasText: user.username });
  await expect(article.getByText("Salvar publicação", { exact: true })).toBeVisible();
  await article.getByRole("button", { name: "Comments (0)" }).click();
  await article.getByPlaceholder("Write a comment…").fill("Editar comentário");
  await settings.getByLabel("Language").selectOption("pt-BR");
  await expect(article.getByPlaceholder("Escreva um comentário…")).toHaveValue("Editar comentário");
  await settings.getByLabel("Idioma").selectOption("en");
  await expect(article.getByPlaceholder("Write a comment…")).toHaveValue("Editar comentário");
  await settings.close();
  await article.getByRole("button", { name: "Send", exact: true }).click();
  await expect(article.getByRole("button", { name: "Edit my comment" })).toBeVisible();
  await article.getByRole("button", { name: "Save post", exact: true }).click();
  await expect(article.getByRole("button", { name: "Remove from saved" })).toBeVisible();

  const saved = () => page.getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Saved", exact: true }).click();
  await saved();
  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByLabel("Collection name").fill("Nova coleção");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByLabel("Move to collection").selectOption({ label: "Nova coleção" });
  await expect(page.getByText("Post moved to the collection.", { exact: true })).toBeVisible();

  await page.reload();
  await saved();
  await page.getByLabel("View collection").selectOption({ label: "Nova coleção" });
  await expect(page.getByLabel("Move to collection").locator("option:checked")).toHaveText("Nova coleção");
  await expect(article.getByText("Salvar publicação", { exact: true })).toBeVisible();
  await article.getByRole("button", { name: "Comments (1)" }).click();
  await expect(article.getByText("Editar comentário", { exact: true })).toBeVisible();
});

test("o idioma escolhido no login orienta a API mesmo com outro idioma no navegador",async({page})=>{
  await page.goto("/");
  await page.getByLabel("Idioma").selectOption("en");
  await page.getByPlaceholder("Email",{exact:true}).fill("test-lang@example.invalid");
  await page.getByPlaceholder("Password",{exact:true}).fill("not-a-real-account");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid email or password.");
  await page.getByLabel("Language").selectOption("pt-BR");
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Email ou senha inválidos.");
});
