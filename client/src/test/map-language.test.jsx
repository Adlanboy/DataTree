import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import MapView from "../Nearby.jsx";
import LocalEvent from "../LocalEvent.jsx";

function switchToEnglish() {
  fireEvent.change(screen.getByLabelText("Idioma"), {target:{value:"en"}});
}

test("trocar o idioma não prorroga a consulta nem solicita outra posição",async t=>{
  const active = new Map();
  const schedule = window.setTimeout.bind(window);
  const cancel = window.clearTimeout.bind(window);
  t.mock.method(window,"setTimeout",(callback,ms,...rest)=>{
    if (ms !== 60000) return schedule(callback,ms,...rest);
    const key = Symbol("expiry");
    active.set(key,callback);
    return key;
  });
  t.mock.method(window,"clearTimeout",key=>{ if (!active.delete(key)) cancel(key); });
  const fetch = vi.fn(async()=>Response.json({people:[]}));
  vi.stubGlobal("fetch",fetch);
  render(<LocaleProvider><LanguagePicker/><MapView user={{latitude:0,longitude:0}}/></LocaleProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Usar região salva"}));
  const [[key,expire]] = active;
  await screen.findByText("Nenhum perfil encontrado com estes filtros.");
  switchToEnglish();
  assert.equal(active.size,1);
  assert.equal(active.get(key),expire);
  assert.equal(fetch.mock.calls.length,1);
  act(()=>expire());
  assert.equal(screen.getByRole("alert").textContent,"Search closed for privacy. Search again to refresh.");
  assert.equal(screen.queryByText("End search"),null);
});

test("a descoberta informa limite, falta de acesso e falha de rede no idioma ativo",async()=>{
  let status=429;
  vi.stubGlobal("fetch",async()=>{
    if (!status) throw new TypeError("Failed to fetch");
    return Response.json({error:"Nome privado"},{status});
  });
  render(<LocaleProvider><LanguagePicker/><MapView user={{latitude:0,longitude:0}}/></LocaleProvider>);
  fireEvent.click(screen.getByText("Usar região salva"));
  await screen.findByText("Muitas buscas seguidas. Aguarde um minuto.");
  switchToEnglish();
  assert.equal(screen.getByRole("alert").textContent,"Too many searches. Wait a minute and try again.");
  for(const [code,label] of [[403,"Discovery is unavailable for this account."],[400,"The selected area is invalid."],[503,"Could not search this area. Try again."],[0,"Network unavailable"]]){
    status=code;
    fireEvent.click(screen.getByText("Use saved area"));
    await screen.findByText(label);
    assert.equal(screen.queryByText("Nome privado"),null);
  }
});

test("a retirada de um evento se mantém após trocar idioma sem consultar o anúncio novamente",async()=>{
  const fetch = vi.fn(async()=>Response.json({error:"Evento não encontrado."},{status:404}));
  vi.stubGlobal("fetch",fetch);
  render(<LocaleProvider><LanguagePicker/><LocalEvent event={{spaceId:"s",id:"e",kind:"event"}}/></LocaleProvider>);
  await screen.findByText("Evento indisponível.");
  switchToEnglish();
  assert.equal(screen.getByRole("alert").textContent,"Event unavailable.");
  assert.equal(fetch.mock.calls.length,1);
  assert.equal(screen.queryByRole("link"),null);
});

test("uma resposta tardia não reabre a busca após suspender o aparelho",async t=>{
  const start = Date.now();
  let time = start;
  t.mock.method(Date,"now",()=>time);
  let resolve;
  vi.stubGlobal("fetch",()=>new Promise(done=>{resolve=done;}));
  render(<LocaleProvider><MapView user={{latitude:0,longitude:0}}/></LocaleProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Usar região salva"}));
  time += 61000;
  await act(async()=>resolve(Response.json({people:[]})));
  assert.match(screen.getByRole("alert").textContent,/encerrada por privacidade/);
  assert.equal(screen.queryByText("Nenhum perfil encontrado com estes filtros."),null);
  assert.equal(screen.getByRole("button",{name:"Usar região salva"}).disabled,false);
});
