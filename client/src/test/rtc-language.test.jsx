import React from "react";
import "./setup.js";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider } from "../Locale.jsx";
import { MediaRouteError } from "../rtc.js";
import ChatCall from "../ChatCall.jsx";
import SpaceLive from "../SpaceLive.jsx";

const englishFailure = "The network could not establish a media connection. Check your connection or TURN service.";
class NoRoute {
  iceGatheringState = "complete";
  addTransceiver() {}
  async createOffer() { return {type:"offer",sdp:"v=0\r\n"}; }
  async setLocalDescription(description) { this.localDescription=description; }
  close() {}
}
function prepare(fetch) {
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("RTCPeerConnection",NoRoute);
  window.RTCPeerConnection=NoRoute;
  vi.stubGlobal("fetch",fetch);
}
afterEach(()=>{delete window.RTCPeerConnection;});

test("a chamada avisa em inglês quando não há rota de mídia e encerra a sessão",async()=>{
  const requests=[];
  const onFlash=vi.fn();
  const peer={id:"p",username:"Contato"};
  prepare(async(url,options)=>{
    if (options.method!=="POST") return Response.json(null);
    requests.push(url);
    return Response.json({id:"a",accepted:true,peer,kind:"audio"});
  });
  vi.stubGlobal("navigator",{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})}});
  render(<LocaleProvider><ChatCall onFlash={onFlash} Modal={({children})=><section>{children}</section>}
    live={new window.EventTarget()} onClose={()=>{}} invite={{peer,kind:"audio"}} /></LocaleProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Call"}));
  await waitFor(()=>assert.deepEqual(onFlash.mock.calls,[[englishFailure]]));
  assert.deepEqual(requests,["/api/calls","/api/calls/a/end"]);
});

test("a transmissão traduz o erro local, preservando texto idêntico devolvido pela API",async()=>{
  const external=new MediaRouteError().message;
  const onFlash=vi.fn();
  let rejected=false;
  prepare(async()=>rejected ? Response.json({error:external},{status:503}) : Response.json({id:"s",lease:"lease"}));
  render(<LocaleProvider><SpaceLive onFlash={onFlash} refresh={()=>{}}
    detail={{id:"group",member:true,broadcast:"s"}} /></LocaleProvider>);
  const start=()=>fireEvent.click(screen.getByRole("button",{name:"Watch live"}));
  start();
  await waitFor(()=>assert.deepEqual(onFlash.mock.calls,[[englishFailure]]));
  rejected=true;
  start();
  await waitFor(()=>assert.deepEqual(onFlash.mock.calls,[[englishFailure],[external]]));
});
