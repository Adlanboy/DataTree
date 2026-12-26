import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProtectedVideo } from "../Videos.jsx";
import LibraryPanel from "../LibraryPanel.jsx";
import { UploadBatch } from "../LibraryTools.jsx";

const Modal = ({children}) => <div>{children}</div>;
const file = { id: "clip", name: "Aula.mp4", type: "video/mp4", streamable: true };

it("vídeo usa uma rota autenticada, permite velocidade e respeita economia de dados", async () => {
  const calls = [];
  localStorage.setItem("dt_save_data", "1");
  vi.stubGlobal("fetch", async (url, options) => {
    calls.push([url,options.method]);
    return Response.json({ url: "/api/files/clip/stream", compact: true, captions: true });
  });
  render(<ProtectedVideo file={file} autoPlay />);
  const player = await screen.findByLabelText(file.name);
  assert.equal(player.getAttribute("src"),"/api/files/clip/stream?quality=360");
  assert.equal(player.preload,"none");
  assert.equal(player.autoplay,false);
  assert(player.querySelector("track"));
  assert.deepEqual(calls,[["/api/files/clip/stream","POST"]]);
  fireEvent.change(screen.getByLabelText("Velocidade"), { target: { value: "1.5" } });
  assert.equal(player.playbackRate,1.5);
  fireEvent.change(screen.getByLabelText("Qualidade"), { target: { value: "original" } });
  assert.equal(player.getAttribute("src"), "/api/files/clip/stream");
});

it("a biblioteca persiste o favorito e recarrega a cota", async () => {
  const info = { used: 30, limit: 50, folders: [], favorites: [], duplicates: [], received: [], trash: [], grants: [] };
  vi.stubGlobal("fetch", async (url,options) => {
    if (url === "/api/library/clip/favorite") {
      assert.equal(options.method,"PUT");
      assert.equal(JSON.parse(options.body).favorite,true);
      info.favorites.push(file.id);
      return new Response(null,{status:204});
    }
    return Response.json(info);
  });
  render(<LibraryPanel Modal={Modal} files={[file]} selected={file} load={async () => {}} fmtSize={String} />);
  fireEvent.click(await screen.findByRole("button", { name: "Favoritar" }));
  assert(await screen.findByRole("button",{ name: "Remover dos favoritos" }));
  assert.equal(screen.getByRole("progressbar").value,30);
});

it("arrastar vários arquivos envia no máximo três simultaneamente", async () => {
  let inflight = 0, high = 0;
  const uploaded = vi.fn();
  vi.stubGlobal("fetch", async () => {
    high = Math.max(high, ++inflight);
    await new Promise((resolve) => setTimeout(resolve,10));
    inflight--;
    return Response.json({});
  });
  render(<UploadBatch Modal={Modal} fmtSize={String} initialFolder="" onUploaded={uploaded} />);
  fireEvent.drop(screen.getByText("Arraste arquivos para cá"), {
    dataTransfer: { files: Array.from({ length: 5 },(_,i) => new File(["Oi"], i + ".txt")) },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name:"Enviar arquivos" }));
  await waitFor(() => assert.equal(uploaded.mock.calls.length,1));
  assert.deepEqual(uploaded.mock.calls[0][0],{ sent:5, remaining:0 });
  assert.equal(high,3);
});

it("legendas geradas exigem autorização e uma revisão separada para serem publicadas", async () => {
  const info = { used: 30, limit: 50, folders: [], favorites: [], duplicates: [], received: [], trash: [], grants: [],videoEditing:true };
  const generated = "WEBVTT\n\n00:00.000 --> 00:02.000\nPrimeiro";
  const calls=[];
  vi.stubGlobal("fetch", async (url,options) => {
    if (url === "/api/library") return Response.json(info);
    if (!options.method) return Response.json({enabled:true,provider:"https://example.test"});
    calls.push([url,JSON.parse(options.body)]);
    return Response.json({captions:generated});
  });
  render(<LibraryPanel Modal={Modal} files={[file]} selected={file} load={async () => {}} fmtSize={String} />);
  fireEvent.click(await screen.findByText("Gerar legendas com ROOT AI"));
  const generate = screen.getByRole("button", {name:"Gerar transcrição com tempos"});
  assert(generate.disabled);
  fireEvent.click(screen.getByLabelText(/Autorizo o envio do áudio/));
  fireEvent.click(generate);
  const field = await screen.findByLabelText("Revisar WebVTT");
  assert.equal(field.value,generated);
  assert.deepEqual(calls,[["/api/assistant/video-captions",{fileId:"clip",provider:"https://example.test",consent:true}]]);
  const revised = generated.replace("Primeiro","Revisado");
  fireEvent.change(field,{target:{value:revised}});
  fireEvent.click(screen.getByRole("button",{name:"Aplicar e substituir legendas"}));
  await screen.findByText("Legendas atualizadas.");
  assert.deepEqual(calls[1],["/api/files/clip/captions",{captions:revised}]);
});

it("posição, capa e contagem pertencem ao vídeo atual mesmo ao trocar de qualidade ou arquivo",async()=>{
  localStorage.setItem("dt_save_data","1");
  const writes=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    if(options.method==="PUT") {
      writes.push([url,JSON.parse(options.body)]);
      return new Response(null,{status:204});
    }
    return Response.json({url,compact:true,position:url.includes("clip")?16:3,views:8,owner:true,cover:true});
  });
  const {rerender}=render(<ProtectedVideo file={file}/>);
  const first=await screen.findByLabelText(file.name);
  Object.defineProperty(first,"duration",{value:70});
  fireEvent.loadedMetadata(first);
  assert.equal(first.currentTime,16);
  assert.ok(screen.getByText("8 espectadores únicos"));
  first.currentTime=23;
  fireEvent.pause(first);
  fireEvent.change(screen.getByLabelText("Qualidade"),{target:{value:"original"}});
  first.currentTime=0;
  fireEvent.loadedMetadata(first);
  assert.equal(first.currentTime,23);
  fireEvent.click(screen.getByText("Usar quadro atual como capa"));
  await screen.findByText(/Capa solicitada/);
  assert.deepEqual(writes,[["/api/files/clip/progress",{position:23}],["/api/files/clip/cover",{second:23}]]);
  rerender(<ProtectedVideo file={{...file,id:"second",name:"Outro.mp4"}}/>);
  const second=await screen.findByLabelText("Outro.mp4");
  Object.defineProperty(second,"duration",{value:70});
  fireEvent.loadedMetadata(second);
  assert.equal(second.currentTime,3);
  assert.equal(screen.queryByText(/Capa solicitada/),null);
});

it("janela flutuante continua com página oculta, pausa ao sair e informa recusa",async t=>{
  localStorage.setItem("dt_save_data","1");
  vi.stubGlobal("fetch",async url=>Response.json({url}));
  for(const [key,value] of Object.entries({pictureInPictureEnabled:true,pictureInPictureElement:null,hidden:false})) {
    Object.defineProperty(document,key,{value,writable:true,configurable:true});
    t.after(()=>{delete document[key];});
  }
  render(<ProtectedVideo file={file}/>);
  const video=await screen.findByLabelText(file.name);
  const button=screen.getByText("Janela flutuante");
  video.pause=vi.fn();
  video.requestPictureInPicture=async()=>{
    document.pictureInPictureElement=video;
    fireEvent(video,new window.Event("enterpictureinpicture"));
  };
  fireEvent.click(button);
  document.hidden=true;
  fireEvent(document,new window.Event("visibilitychange"));
  assert.equal(video.pause.mock.calls.length,0);
  document.pictureInPictureElement=null;
  fireEvent(video,new window.Event("leavepictureinpicture"));
  assert.equal(video.pause.mock.calls.length,1);
  // A WebView may keep the old PiP element until the leave callback returns.
  fireEvent.click(button);
  assert.equal(document.pictureInPictureElement,video);
  fireEvent(video,new window.Event("leavepictureinpicture"));
  assert.equal(video.pause.mock.calls.length,2);
  document.pictureInPictureElement=null;
  video.requestPictureInPicture=async()=>{throw new Error("permission");};
  fireEvent.click(button);
  await screen.findByText(/Janela flutuante indisponível/);
});

it("editor preserva a seleção após erro e envia apenas os dois intervalos propostos",async()=>{
  const info={used:30,limit:80,folders:[],favorites:[],duplicates:[],received:[],trash:[],grants:[],videoEditing:true};
  const edits=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    if(url==="/api/library") return Response.json(info);
    if(url!=="/api/library/video-edit") return Response.json({enabled:false});
    edits.push(JSON.parse(options.body));
    if(edits.length===1) return Response.json({error:"Tente mais tarde"},{status:503});
    return Response.json({id:"edit"});
  });
  render(<LibraryPanel Modal={Modal} files={[file,{...file,id:"b",name:"Outro.mp4"}]} selected={file}
    load={async()=>{}} fmtSize={String}/>);
  fireEvent.click(await screen.findByText("Recortar e juntar vídeos"));
  fireEvent.change(screen.getByLabelText("Segundo trecho"),{target:{value:"b"}});
  fireEvent.change(screen.getAllByLabelText("Início em segundos")[0],{target:{value:"1.5"}});
  fireEvent.change(screen.getAllByLabelText("Duração em segundos")[1],{target:{value:"3"}});
  const submit=screen.getByRole("button",{name:"Gerar vídeo"});
  fireEvent.click(submit);
  await screen.findByText(/Tente mais tarde/);
  fireEvent.click(submit);
  await screen.findByText("Vídeo salvo na biblioteca.");
  assert.equal(edits.length,2);
  assert.deepEqual(edits[0],edits[1]);
  assert.deepEqual(edits[0].clips,[{fileId:"clip",start:1.5,seconds:5},{fileId:"b",start:0,seconds:3}]);
});

it("biblioteca integra duplicatas, busca, compartilhamento por pasta e cópia compactada",async()=>{
  const doc={id:"nota",name:"minuta.txt",type:"text/plain"};
  const info={used:30,limit:80,folders:["Equipe"],favorites:[],duplicates:["nota"],received:[],trash:[],grants:[]};
  const writes=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    if(url==="/api/library") return Response.json(info);
    writes.push([url,JSON.parse(options.body)]);
    if(url.endsWith("/extract")) return Response.json({text:"Proposta de trabalho"});
    if(url.endsWith("/search")) return Response.json([doc]);
    return new Response(null,{status:204});
  });
  render(<LibraryPanel Modal={Modal} files={[doc]} selected={doc} load={async()=>{}} fmtSize={String}/>);
  const click=async name=>fireEvent.click(await screen.findByRole("button",{name}));
  const change=(label,value)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
  fireEvent.click(await screen.findByText("Conteúdo duplicado (1)"));
  await click("Ler e indexar texto");
  await screen.findByText("Proposta de trabalho");
  fireEvent.click(screen.getByText("Buscar nos documentos indexados"));
  change("Texto no documento","trabalho");
  await click("Pesquisar conteúdo");
  await waitFor(()=>assert.equal(screen.getAllByRole("button",{name:doc.name}).length,2));
  change("Pasta de destino","Equipe");
  await click("Compactar .gz");
  await screen.findByText("Cópia salva.");
  fireEvent.click(screen.getByText("Compartilhar com uma pessoa"));
  change("Nome de usuário","alice");
  await click("Liberar pasta");
  await screen.findByText("Pasta compartilhada.");
  assert.deepEqual(writes.slice(-2),[
    ["/api/library/nota/copy",{folder:"Equipe",gzip:true}],
    ["/api/library/grants",{username:"alice",mode:"read",folder:"Equipe"}]
  ]);
});
