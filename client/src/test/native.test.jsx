import "./setup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { request } from "../api.js";
import { NativeSettings } from "../native.jsx";

function android(allow = true) {
  const handlers = new Map();
  const push = {
    addListener(event, listener) {
      handlers.set(event, listener);
      return { remove: async () => handlers.delete(event) };
    },
    requestPermissions: vi.fn(async () => ({ receive: allow ? "granted" : "denied" })),
    register: vi.fn(async () => handlers.get("registration")({ value: "demo-device".repeat(5) })),
    unregister: vi.fn(async () => {}),
  };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { PushNotifications: push } };
  return { push, handlers };
}
function configure() {
  const meta = document.createElement("meta");
  meta.name = "datatree-push";
  meta.content = "fcm";
  document.head.appendChild(meta);
  localStorage.setItem("datatree_token", "local-session");
  const send = vi.fn(async (_url, options) => options.method
    ? new Response(null, { status: 204 })
    : Response.json({ enabled: false, available: true }));
  vi.stubGlobal("fetch", send);
  return send;
}
afterEach(() => {
  document.querySelector('meta[name="datatree-push"]')?.remove();
  delete window.Capacitor;
});

test("unconfigured app neither registers nor asks for permissions", () => {
  const { push } = android();
  render(<NativeSettings user={{ id: "test" }} />);
  assert.ok(screen.getByText(/indisponíveis nesta instalação/));
  assert.equal(push.requestPermissions.mock.calls.length, 0);
});
test("Android opts in only after a user gesture and can unsubscribe", async () => {
  const { push, handlers } = android();
  const send = configure();
  render(<NativeSettings user={{ id: "test" }} />);
  const enable = await screen.findByRole("button", { name: /Ativar avisos/ });
  assert.equal(push.requestPermissions.mock.calls.length, 0);
  fireEvent.click(enable);
  const disable = await screen.findByRole("button", { name: /Desativar avisos/ });
  assert.equal(handlers.size, 0);
  assert.equal(send.mock.calls[1][0], "/api/me/android-push");
  assert.equal(send.mock.calls[1][1].method, "PUT");
  assert.equal(send.mock.calls[1][1].headers.get("Authorization"), "Bearer local-session");
  fireEvent.click(disable);
  await waitFor(() => assert.equal(push.unregister.mock.calls.length, 1));
  assert.equal(send.mock.calls[2][1].method, "DELETE");
});
test("denied Android notification permission does not result in server registration", async () => {
  const { push } = android(false);
  const send = configure();
  render(<NativeSettings user={{ id: "test" }} />);
  fireEvent.click(await screen.findByRole("button", { name: /Ativar avisos/ }));
  assert.match((await screen.findByRole("alert")).textContent, /não permitiu/);
  assert.equal(push.register.mock.calls.length, 0);
  assert.equal(send.mock.calls.length, 1);
});
test("the API helper cannot forward authorization to an external preview", async () => {
  const send = configure();
  for (const url of ["https://example.org/api/preview", "//example.org/api/photo", "/api/../unsafe"]) {
    await assert.rejects(request(url), /Endereço da API inválido/);
  }
  assert.equal(send.mock.calls.length, 0);
});
