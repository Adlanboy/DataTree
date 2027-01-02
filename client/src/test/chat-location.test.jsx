import React from "react";
import "./setup.js";
import {it} from "node:test";
import assert from "node:assert/strict";
import {render,fireEvent,screen,act} from "@testing-library/react";
import {vi} from "./mocks.js";
import {ChatMore} from "../ChatTools.jsx";
import MapView from "../Nearby.jsx";

it("GPS tardio não altera rascunho após cancelar, fechar, trocar de contato ou perder acesso",()=>{
  const pending=[];
  vi.stubGlobal("navigator",{geolocation:{getCurrentPosition:(ok,fail,opts)=>{
    assert.equal(opts.enableHighAccuracy,false);
    pending.push(ok);
  }}});
  const location=vi.fn(), close=vi.fn();
  const view=(id,allowed=true)=><ChatMore contact={{id}} onFlash={vi.fn()} onLocation={allowed?location:null} onClose={close} ttl={0} setTtl={vi.fn()}/>;
  const {rerender,unmount}=render(view("a"));
  const start=()=>fireEvent.click(screen.getByText(/Inserir localização aproximada/));
  const finish=()=>act(()=>pending.shift()({coords:{latitude:-5.81323,longitude:-35.21156}}));
  start();
  fireEvent.click(screen.getByText("Cancelar localização"));
  start();
  finish();
  rerender(view("b"));
  finish();
  start();
  rerender(view("b",false));
  finish();
  assert.equal(location.mock.calls.length,0);
  assert.equal(close.mock.calls.length,0);
  rerender(view("b"));
  start();
  finish();
  assert.deepEqual(location.mock.calls,[["Localização aproximada https://www.openstreetmap.org/?mlat=-5.81&mlon=-35.21#map=13/-5.81/-35.21"]]);
  start();
  unmount();
  finish();
  assert.equal(location.mock.calls.length,1);
});

it("mapa interrompe uma leitura pendente antes de enviar a região",async t=>{
  const orig=window.isSecureContext;
  window.isSecureContext=true;
  t.after(()=>{window.isSecureContext=orig;});
  const fetch=vi.fn();
  vi.stubGlobal("fetch",fetch);
  let receive;
  vi.stubGlobal("navigator",{geolocation:{getCurrentPosition:cb=>{receive=cb;}}});
  const {rerender}=render(<MapView user={{id:"a"}}/>);
  for(const reason of ["cancel","hide","minor"]){
    fireEvent.click(screen.getByText("Usar localização uma vez"));
    if(reason==="cancel")fireEvent.click(screen.getByText("Cancelar consulta"));
    if(reason==="hide")fireEvent(window,new window.Event("pagehide"));
    if(reason==="minor")rerender(<MapView user={{id:"a",identity:{location:{age:"minor"}}}}/>);
    await act(async()=>receive({coords:{latitude:0,longitude:0}}));
  }
  assert.equal(fetch.mock.calls.length,0);
});
