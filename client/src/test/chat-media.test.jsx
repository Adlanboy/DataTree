import React from "react";
import "./setup.js";
import { it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render,screen,fireEvent,waitFor,within } from "@testing-library/react";
import { Messages } from "../main.jsx";
import { ChatStudio } from "../ChatMedia.jsx";

const contact = {id:"their",name:"Ana",username:"ana"};
const me = {id:"mine",name:"Bia",username:"bia"};
const json = (value,status=200) => new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
const button = (name) => screen.findByRole("button",{name});
let rows, requests, stopTrack;
function chat() {
  return render(<Messages initialContact={contact} user={me} onFlash={vi.fn()}/>);
}
const object = URL.createObjectURL, release = URL.revokeObjectURL;
beforeEach(() => {
  URL.createObjectURL=vi.fn(() => "blob:chat-media-test");
  URL.revokeObjectURL=vi.fn();
  rows=[];
  requests=[];
  stopTrack=vi.fn();
  navigator.mediaDevices={getUserMedia:vi.fn(async () => ({getTracks:() => [{stop:stopTrack}]}))};
  vi.stubGlobal("fetch",async (url,opts) => {
    requests.push({url,opts});
    if (url.endsWith("/conversations")) return json([contact]);
    if (url.endsWith("/messages/their")) return json(rows);
    if (url.endsWith("/consume")) return new Response(new Blob(["audio"],{type:"audio/webm"}));
    if (url.endsWith("/upload")) return json({id:"new"},201);
    if (url.endsWith("/messages/item/sent")) {
      rows=[{...rows[0],text:JSON.parse(opts.body).value}];
      return json(rows[0]);
    }
    return json({});
  });
});
afterEach(() => {
  URL.createObjectURL=object;
  URL.revokeObjectURL=release;
  delete navigator.mediaDevices;
});
it("revisão de voz passa por pausa e retomada, permite velocidade e envia uma única vez",async () => {
  vi.stubGlobal("MediaRecorder",class {
    mimeType="audio/webm;codecs=opus";
    start() { this.state="recording"; }
    pause() { this.state="paused"; }
    resume() { this.state="recording"; }
    stop() {
      this.state="inactive";
      this.ondataavailable({data:new window.Blob(["test"])});
      this.onstop();
    }
  });
  chat();
  fireEvent.click(await button("Gravar áudio"));
  fireEvent.click(await button("Pausar"));
  fireEvent.click(await button("Retomar"));
  fireEvent.click(await button("Parar e revisar"));
  fireEvent.click(await button("1,5×"));
  assert.equal(screen.getByLabelText("Revisar gravação ou mídia").playbackRate,1.5);
  assert.ok(stopTrack.mock.calls.length);
  assert.equal(requests.some(({url}) => url.endsWith("/upload")),false);
  fireEvent.click(screen.getByLabelText("Visualização única"));
  fireEvent.change(screen.getByLabelText("Legenda"),{target:{value:"Oi"}});
  fireEvent.click(await button("Enviar uma vez"));
  await waitFor(() => assert.equal(requests.filter(({url}) => url.endsWith("/upload")).length,1));
  const form=requests.find(({url}) => url.endsWith("/upload")).opts.body;
  assert.equal(form.get("once"),"1");
  assert.equal(form.get("file").type,"audio/webm");
  assert.equal(form.get("to"),contact.id);
  assert.equal(form.get("text"),"Oi");
});
it("alterna câmera, revisa a galeria e descarta sem enviar",async () => {
  chat();
  fireEvent.click(await button("Câmera e galeria"));
  fireEvent.click(await button("Alternar câmera"));
  const shutter=await button("Fotografar");
  assert.equal(shutter.disabled,true);
  const preview=screen.getByLabelText("Câmera");
  Object.defineProperties(preview,{videoWidth:{value:640},videoHeight:{value:480}});
  fireEvent.loadedData(preview);
  assert.equal(shutter.disabled,false);
  assert.equal(navigator.mediaDevices.getUserMedia.mock.calls[1][0].video.facingMode.ideal,"user");
  fireEvent.change(screen.getByLabelText("Escolher da galeria"),{
    target:{files:[new File(["imagem"],"foto.png",{type:"image/png"})]},
  });
  await button("Recortar quadrado central");
  fireEvent.click(await button("Cancelar"));
  assert.equal(requests.some(({url}) => url.endsWith("/upload")),false);
  assert.equal(stopTrack.mock.calls.length,2);
  assert.equal(URL.revokeObjectURL.mock.calls.length,1);
});
it("só consome mídia de uso único após confirmação, com limpeza ao fechar",async () => {
  rows=[{id:"sent",sender_id:contact.id,receiver_id:me.id,once:{kind:"audio",expires:Date.now()+60000}}];
  chat();
  fireEvent.click(await button(/Abrir áudio uma vez/));
  assert.equal(requests.some(({url}) => url.endsWith("/consume")),false);
  fireEvent.click(await button("Abrir agora"));
  await screen.findByLabelText("Áudio");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button",{name:"Fechar"}));
  assert.equal(requests.filter(({url}) => url.endsWith("/consume")).length,1);
  assert.equal(URL.revokeObjectURL.mock.calls.length,1);
  assert.ok(screen.getByText("Mídia aberta"));
});
it("edição atualiza a mensagem sem alterar o rascunho",async () => {
  rows=[{id:"sent",sender_id:me.id,receiver_id:contact.id,text:"Inicial"}];
  chat();
  const input = await screen.findByLabelText("Escreva uma mensagem");
  fireEvent.change(input,{target:{value:"Meu rascunho"}});
  fireEvent.click(await button("Opções da mensagem"));
  fireEvent.click(screen.getByText("Editar texto"));
  fireEvent.change(screen.getByLabelText("Novo texto"),{target:{value:"Editada aqui"}});
  fireEvent.click(await button("Salvar texto"));
  await screen.findByText("Editada aqui");
  assert.equal(input.value,"Meu rascunho");
});

it("GIF da galeria mantém formato no envio e avisa que o recorte é estático",async()=>{
  chat();
  fireEvent.click(await button("Câmera e galeria"));
  fireEvent.change(screen.getByLabelText("Escolher da galeria"),{target:{files:[
    new File(["GIF89a"],"movimento.gif",{type:"image/gif"})
  ]}});
  await button("Recortar como foto estática");
  fireEvent.click(await button("Enviar mídia"));
  await waitFor(()=>assert.ok(requests.find(r=>r.url.endsWith("/upload"))));
  assert.equal(requests.find(r=>r.url.endsWith("/upload")).opts.body.get("file").type,"image/gif");
});

it("a câmera privada cancela quando a página fica oculta e libera a permissão tardia sem enviar",async()=>{
  let grant;
  const attach=vi.fn(),send=vi.fn(),close=vi.fn();
  navigator.mediaDevices.getUserMedia=vi.fn(()=>new Promise(resolve=>{grant=resolve;}));
  const ModeModal=({children})=><section>{children}</section>;
  const view=render(<ChatStudio ModeModal={ModeModal} mode="camera" text="" onRecord={vi.fn()}
    onSend={send} onClose={close} onProtectedMedia={attach}/>);
  assert.equal(navigator.mediaDevices.getUserMedia.mock.calls[0][0].audio,false);
  assert.equal(screen.queryByLabelText("Escolher da galeria"),null);
  assert.equal(screen.queryByText("Gravar vídeo com som"),null);
  const previous=Object.getOwnPropertyDescriptor(document,"hidden");
  try {
    Object.defineProperty(document,"hidden",{value:true,configurable:true});
    fireEvent(document,new window.Event("visibilitychange"));
    assert.equal(close.mock.calls.length,1);
  } finally {
    if(previous) Object.defineProperty(document,"hidden",previous);
    else delete document.hidden;
  }
  view.unmount();
  grant({getTracks:()=>[{stop:stopTrack}]});
  await waitFor(()=>assert.equal(stopTrack.mock.calls.length,1));
  assert.equal(attach.mock.calls.length,0);
  assert.equal(send.mock.calls.length,0);
  assert.deepEqual(requests,[]);
});
