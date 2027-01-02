import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("publicação pelo celular, voto de outra conta, ocultação e restauração", async ({ page, request }) => {
  async function register() {
    const username = "post" + randomUUID().slice(0, 8);
    const response = await request.post("/api/auth/register", {
      data: { name: username, username, email: username + "@example.org", password: randomUUID() },
    });
    expect(response.status()).toBe(201);
    return response.json();
  }
  const author = await register(), friend = await register();
  await page.setViewportSize({ width: 360, height: 800 });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await page.evaluate((token) => localStorage.setItem("datatree_token", token), author.token);
  await page.reload();
  await page.getByPlaceholder("Compartilhe algo com sua rede…").fill("Encontro #Bairro @" + friend.user.username);
  await page.locator(".feed-extra summary").click();
  await page.locator(".feed-extra").getByLabel(/Enquete/).fill("Sábado\nDomingo");
  await page.getByLabel("Avisar sobre conteúdo sensível").check();
  await click("Publicar");
  const own = page.locator("article.post").filter({ hasText: author.user.username });
  await expect(own.getByText("Conteúdo sensível", { exact: true })).toBeVisible();
  await page.evaluate((token) => localStorage.setItem("datatree_token", token), friend.token);
  await page.reload();
  const reader = page.locator("article.post").filter({ hasText: author.user.username });
  await reader.getByRole("button", { name: "Ver conteúdo" }).click();
  await reader.getByRole("button", { name: "Sábado 0" }).click();
  await expect(reader.getByText("Enquete · 1 voto")).toBeVisible();
  await reader.getByRole("button", { name: "#Bairro" }).click();
  await expect(page.getByText(/Publicações sobre/)).toBeVisible();
  await reader.getByRole("button", { name: "Mais opções" }).click();
  await reader.getByRole("button", { name: "Ocultar do feed" }).click();
  await expect(reader).toHaveCount(0);
  await click("Ocultas");
  await reader.getByRole("button", { name: "Mais opções" }).click();
  await reader.getByRole("button", { name: "Mostrar no feed" }).click();
  await expect(reader).toHaveCount(0);
  await click("Comunidade");
  await reader.getByRole("button", { name: "Ver conteúdo" }).click();
  await expect(reader.getByRole("button", { name: /Sábado 1/ })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});
