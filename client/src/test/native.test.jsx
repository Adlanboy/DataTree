import "./setup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { request } from "../api.js";
import { bootNative, lightImpact } from "../native-bridge.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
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


test("a vibração só aparece no aplicativo com o plugin nativo", async () => {
  const app = <NativeSettings user={{id:"test"}}/>;
  const { rerender } = render(app);
  assert.equal(screen.queryByRole("switch"), null);
  android();
  rerender(<NativeSettings user={{id:"test"}}/>);
  assert.equal(screen.queryByRole("switch"), null);
  assert.equal(await lightImpact(), false);
});

test("o switch silencia navegação e teste, persiste entre contas e respeita movimento reduzido", async t => {
  android();
  const impact = vi.fn(async () => {});
  const media = new window.EventTarget();
  media.matches = false;
  window.Capacitor.Plugins.Haptics = { impact };
  window.Capacitor.Plugins.App = { addListener(){}, getLaunchUrl: async () => undefined };
  window.matchMedia = () => media;
  t.after(() => { delete window.matchMedia; });
  let click;
  const events = t.mock.method(document,"addEventListener",(type,handler) => {
    if (type === "click") click = handler;
  });
  bootNative();
  events.mock.restore();
  const target = document.createElement("button");
  target.className = "primary";
  click({target,isTrusted:false});
  assert.equal(impact.mock.calls.length,0);
  click({target,isTrusted:true});
  assert.deepEqual(impact.mock.calls,[[{style:"LIGHT"}]]);
  const app = id => <LocaleProvider><LanguagePicker/><NativeSettings user={{id}}/></LocaleProvider>;
  const {unmount} = render(app("one"));
  const toggle = screen.getByRole("switch",{name:/Vibrar ao navegar/});
  assert.equal(toggle.checked,true);
  fireEvent.click(toggle);
  assert.equal(localStorage.getItem("datatree_android_haptics"),"off");
  unmount();
  render(app("two"));
  assert.equal(screen.getByRole("switch").checked,false);
  const button = screen.getByRole("button",{name:"Testar vibração"});
  assert.equal(button.disabled,true);
  fireEvent.click(button);
  click({target,isTrusted:true});
  assert.equal(await lightImpact(),false);
  assert.equal(impact.mock.calls.length,1);
  fireEvent.click(screen.getByRole("switch"));
  assert.equal(impact.mock.calls.length,1);
  assert.equal(button.disabled,false);
  media.matches = true;
  fireEvent(media,new Event("change"));
  assert.equal(button.disabled,true);
  assert.equal(await lightImpact(),false);
  click({target,isTrusted:true});
  assert.equal(impact.mock.calls.length,1);
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert.ok(screen.getByText(/Vibration is paused/));
  media.matches = false;
  fireEvent(media,new Event("change"));
  fireEvent.click(screen.getByRole("button",{name:"Test vibration"}));
  await screen.findByText("Test sent to Android.");
  assert.equal(impact.mock.calls.length,2);
  impact.mockRejectedValueOnce(new Error("plugin failure"));
  fireEvent.click(button);
  await screen.findByText("Vibration unavailable.");
});

test("a falha de gravação preserva o silêncio da sessão e permite tentar de novo", async t => {
  android();
  const impact = vi.fn(async () => {});
  window.Capacitor.Plugins.Haptics = { impact };
  render(<NativeSettings user={{id:"test"}}/>);
  const toggle = screen.getByRole("switch");
  const storage = t.mock.method(Object.getPrototypeOf(localStorage),"setItem",()=>{ throw new Error("quota"); });
  fireEvent.click(toggle);
  assert.match(screen.getByRole("alert").textContent,/só nesta sessão/);
  assert.equal(await lightImpact(),false);
  assert.equal(impact.mock.calls.length,0);
  storage.mock.restore();
  fireEvent.click(toggle);
  assert.equal(screen.queryByRole("alert"),null);
  assert.equal(localStorage.getItem("datatree_android_haptics"),"on");
});

test("o seletor nativo acompanha a troca de idioma sem modificar texto pessoal",async t=>{
  android();
  const calls=[];
  window.Capacitor.Plugins.App={addListener(){},getLaunchUrl:async()=>undefined};
  window.Capacitor.Plugins.Share={share:async args=>calls.push(args)};
  const events=t.mock.method(document,"addEventListener",()=>{});
  const before=document.documentElement.lang;
  t.after(()=>{ delete navigator.share; document.documentElement.lang=before; });
  bootNative();
  events.mock.restore();
  const content={title:"Email protegido",text:"Perfil compartilhado"};
  document.documentElement.lang="pt-BR";
  await navigator.share(content);
  document.documentElement.lang="en";
  await navigator.share(content);
  await assert.rejects(navigator.share({url:"invalid"}),/Invalid link/);
  await assert.rejects(navigator.share({url:"https://example.org/"}),/Invalid link/);
  assert.deepEqual(calls,[
    {...content,url:undefined,dialogTitle:"Compartilhar pelo DataTree"},
    {...content,url:undefined,dialogTitle:"Share via DataTree"},
  ]);
});
