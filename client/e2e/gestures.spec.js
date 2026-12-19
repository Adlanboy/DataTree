import { test, expect } from "@playwright/test";
import { account } from "./fixtures.js";

test.use({ viewport: { width: 360, height: 720 }, hasTouch: true, reducedMotion: "reduce" });

test("a barra inferior respeita atalhos, direção, cancelamento e toques simples", async ({ page, request, context }) => {
  const { token, user } = await account(request);
  await page.addInitScript(({ token, id }) => {
    localStorage.setItem("datatree_token", token);
    localStorage.setItem("datatree_preferences_" + id, JSON.stringify({ font: 100, shortcut: "files" }));
  }, { token, id: user.id });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navegação principal" });
  const active = name => expect(nav.locator('[aria-current="page"]')).toHaveAccessibleName(name);
  await active("Feed");
  const session = await context.newCDPSession(page);
  async function swipe(dx, dy = 0, cancel = false, pinch = false) {
    const rect = await nav.boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const touch = (type, ...touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    const touches = (x, y) => pinch ? [{ x, y, id: 1 }, { x: x + 40, y, id: 2 }] : [{ x, y }];
    await touch("touchStart", ...touches(x, y));
    for (const step of [0.3, 0.6, 1]) await touch("touchMove", ...touches(x + step * dx, y + step * dy));
    await touch(cancel ? "touchCancel" : "touchEnd");
  }
  await swipe(100);
  await active("Feed");
  await swipe(-100, 0, true);
  await active("Feed");
  await swipe(-100, 0, false, true);
  await active("Feed");
  await swipe(-30);
  await active("Feed");
  await swipe(0, -100);
  await active("Feed");
  await swipe(-100);
  await active("Vídeos");
  await swipe(-100);
  await active("Arquivos");
  await expect(page.getByRole("heading", { name: "Arquivos", exact: true }).first()).toBeVisible();
  await swipe(100);
  await active("Vídeos");
  await nav.getByRole("button", { name: "Feed" }).tap();
  await active("Feed");
});
