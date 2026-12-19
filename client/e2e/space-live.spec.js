import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({
  launchOptions: {
    ...(existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {}),
    args: ["--use-fake-device-for-media-stream"],
  },
  permissions: ["camera", "microphone"],
});

test("transmissão comunitária com mídia WebRTC, chat e encerramento", async ({ page, browser, request, baseURL }) => {
  test.setTimeout(70000);
  async function register() {
    const username = "live" + randomUUID().slice(0, 8);
    const response = await request.post("/api/auth/register", {
      data: { name: username, username, email: username + "@example.org", password: randomUUID() },
    });
    expect(response.status()).toBe(201);
    return response.json();
  }
  const owner = await register();
  const member = await register();
  const auth = (user) => ({ Authorization: "Bearer " + user.token });
  const group = await request.post("/api/spaces", {
    headers: auth(owner), data: { kind: "community", name: "Sessão ao vivo", public: true },
  });
  expect(group.status()).toBe(201);
  const { id } = await group.json();
  const join = await request.put("/api/spaces/" + id + "/membership", { headers: auth(member) });
  expect(join.status()).toBe(204);
  const login = async (tab, user) => {
    await tab.goto("/");
    await tab.evaluate((token) => localStorage.setItem("datatree_token", token), user.token);
    await tab.goto("/?space=" + id);
  };
  const viewer = await browser.newPage({ baseURL });
  try {
    await login(page, owner);
    const start = page.waitForResponse((response) => response.url().endsWith("/broadcast"));
    await page.getByRole("button", { name: "Ativar câmera e transmitir" }).click();
    expect((await start).status()).toBe(201);
    await login(viewer, member);
    await viewer.getByRole("button", { name: "Assistir ao vivo" }).click();
    const video = viewer.getByLabel("Vídeo ao vivo");
    await expect(video).toHaveJSProperty("readyState", 4, { timeout: 20000 });
    await expect.poll(() => video.evaluate((node) => node.videoWidth)).toBeGreaterThan(0);
    await viewer.getByLabel("Comentário ao vivo").fill("Olá comunidade!");
    await viewer.getByRole("button", { name: "Comentar ao vivo" }).click();
    await expect(page.getByRole("log").getByText(/Olá comunidade!/)).toBeVisible({ timeout: 8000 });
    await page.getByRole("button", { name: "Encerrar transmissão" }).click();
    await expect(video).toHaveCount(0, { timeout: 8000 });
  } finally { await viewer.close(); }
});
