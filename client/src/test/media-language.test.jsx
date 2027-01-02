import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { ProtectedVideo } from "../Videos.jsx";
import FileAudioPreview from "../FileAudioPreview.jsx";
import LibraryPanel from "../LibraryPanel.jsx";
import { UploadBatch } from "../LibraryTools.jsx";
import { partBytes } from "../upload-parts.ts";

const Modal = ({children}) => <section>{children}</section>;
const mount = child => render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
const change = (input,value) => fireEvent.change(input,{target:{value}});
const english = () => change(screen.getByLabelText("Idioma"),"en");
const portuguese = () => change(screen.getByLabelText("Language"),"pt-BR");
const click = name => fireEvent.click(screen.getByText(name));
const select = (name,files) => fireEvent.change(screen.getByLabelText(name),{target:{files}});
const file = {id:"video",name:"Reprodução",type:"video/mp4",streamable:true};

test("a playlist conserva o título e a troca de idioma mantém o player, a posição e a qualidade", async t => {
  localStorage.setItem("dt_save_data","1");
  const calls = [];
  vi.stubGlobal("fetch",async (url,options) => {
    calls.push([url,options.body]);
    return Response.json({url,compact:true});
  });
  const prompt = window.prompt;
  window.prompt = () => "Assistir depois";
  t.after(() => { window.prompt = prompt; });
  mount(<ProtectedVideo file={file} />);
  const video = await screen.findByLabelText(file.name);
  video.currentTime = 14;
  fireEvent.click(screen.getByText("Reprodução",{selector:"summary"}));
  click("Adicionar à playlist");
  await screen.findByText("Vídeo salvo em Assistir depois.");
  english();
  assert.ok(screen.getByText("Video saved to Assistir depois."));
  assert.equal(screen.getByLabelText(file.name),video);
  assert.equal(video.currentTime,14);
  assert.equal(screen.getByLabelText("Quality").value,"360");
  fireEvent.error(video);
  assert.ok(screen.getByText(/Could not play this video/));
  portuguese();
  assert.ok(screen.getByText(/Não foi possível reproduzir este vídeo/));
  assert.equal(calls.length,2);
  assert.deepEqual(JSON.parse(calls[1][1]),{title:"Assistir depois",add:true});
});

test("editor identifica cada trecho em dois idiomas e mantém as faixas e nomes durante a geração",async () => {
  const edits = [];
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  vi.stubGlobal("fetch",async (url,options) => {
    if (url === "/api/library") return Response.json({used:2,limit:100,folders:[],favorites:[],duplicates:[],received:[],trash:[],grants:[],videoEditing:true});
    if (url === "/api/library/video-edit") {
      edits.push(JSON.parse(options.body));
      return response;
    }
    return Response.json({enabled:false});
  });
  mount(<LibraryPanel files={[file,{...file,id:"b",name:"Trecho"}]} selected={file} Modal={Modal} fmtSize={String} load={()=>{}}/>);
  fireEvent.click(await screen.findByText("Recortar e juntar vídeos"));
  change(screen.getByLabelText("Segundo trecho"),"b");
  change(within(screen.getByRole("group",{name:"Trecho 2"})).getByLabelText("Início em segundos"),"2.5");
  click("Gerar vídeo");
  english();
  assert.equal(screen.getByLabelText("Second clip").selectedOptions[0].textContent,"Trecho");
  assert.equal(within(screen.getByRole("group",{name:"Clip 2"})).getByLabelText("Start in seconds").value,"2.5");
  finish(Response.json({id:"result"}));
  await screen.findByText("Video saved to your library.");
  portuguese();
  assert.ok(screen.getByText("Vídeo salvo na biblioteca."));
  select("Legendas WebVTT",[{size:300001}]);
  await screen.findByText("Arquivo de legendas muito grande.");
  english();
  assert.ok(screen.getByText("Caption file too large."));
  assert.deepEqual(edits,[{clips:[{fileId:file.id,start:0,seconds:5},{fileId:"b",start:2.5,seconds:5}]}]);
});

test("o envio distingue erros locais e do servidor e preserva arquivos pendentes sem repetir as partes",async () => {
  const calls = [];
  vi.stubGlobal("fetch",async url => {
    calls.push(url);
    if (url === "/api/files/upload") return Response.json({error:"Envio não confirmado."},{status:400});
    return Response.json({offset:-1});
  });
  mount(<UploadBatch Modal={Modal} fmtSize={String} onUploaded={()=>{}} />);
  select("Selecionar arquivos",[new File([new Uint8Array(partBytes+1)],"Pasta"),new File(["x"],"Salvar")]);
  click("Enviar arquivos");
  await screen.findByText("Posição de envio inválida.");
  english();
  assert.ok(screen.getByText("Invalid upload position."));
  assert.ok(screen.getByText("Envio não confirmado."));
  assert.ok(screen.getByText(/0 uploaded; 2 pending/));
  assert.ok(screen.getByRole("button",{name:"Remove Pasta"}));
  assert.ok(screen.getByRole("button",{name:"Remove Salvar"}));
  portuguese();
  assert.ok(screen.getByText("Posição de envio inválida."));
  assert.equal(calls.length,2);
});

test("o aviso de áudio muda de idioma sem repetir a leitura da faixa",async () => {
  const api = vi.fn(async url => Response.json({url}));
  vi.stubGlobal("fetch",api);
  mount(<FileAudioPreview file={{...file,type:"audio/mp4"}} Modal={Modal}/>);
  fireEvent.error(await screen.findByLabelText(file.name));
  english();
  assert.ok(screen.getByText(/This browser could not play the audio/));
  assert.equal(api.mock.calls.length,1);
});

test("o limite da prévia antiga permanece traduzível sem baixar o arquivo completo",async () => {
  const blob = vi.fn();
  const api = vi.fn(async () => ({ok:true,headers:new Headers({"Content-Length":String(11*1024*1024)}),blob}));
  vi.stubGlobal("fetch",api);
  mount(<ProtectedVideo file={{...file,streamable:false,previewUrl:"/api/files/video/preview"}} />);
  await screen.findByText(/Servidor sem suporte a streaming/);
  english();
  assert.ok(screen.getByText(/This server does not support streaming/));
  assert.equal(api.mock.calls.length,1);
  assert.equal(blob.mock.calls.length,0);
});
