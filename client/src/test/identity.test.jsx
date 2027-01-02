import React, { useState } from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import MapView, { browserArea } from "../Nearby.jsx";
import { CardEditor } from "../Cards.jsx";
import ProfileShare from "../ProfileShare.jsx";
import { Resume, ResumeFields, VisibilityFields, FollowRequests, Proof } from "../ProfileIdentity.jsx";

const person = { id:"u1", username:"maria", name:"Maria", role:"Médica", region:{ latitude:-5.8, longitude:-35.2 },
  kind:"business", interests:"Filmes", common:1, withinKm:5 };
const user = { id:"u3",username:"meu",latitude:-5.8,longitude:-35.2,showOnMap:true };
const response = data => new Response(JSON.stringify(data),{ headers:{ "Content-Type":"application/json" } });
const byButton = name => screen.getByRole("button",{ name });

it("região do GPS é aproximada antes de sair do aparelho", async () => {
  Object.defineProperty(window,"isSecureContext",{value:true,configurable:true});
  vi.stubGlobal("navigator", { geolocation:{
    getCurrentPosition: resolve => resolve({coords:{latitude:-5.8113,longitude:-35.209}}),
  }});
  assert.deepEqual(await browserArea(),person.region);
});

it("marcadores agrupados no mapa permitem escolher perfis, filtrar e iniciar conversa",async () => {
  vi.stubGlobal("Element",window.Element);
  const second = { ...person,id:"u2",username:"bruno",name:"Bruno",role:"Designer",kind:"creator",common:0,interests:"Design",withinKm:15 };
  const open = vi.fn(), speak = vi.fn();
  vi.stubGlobal("fetch",async (url, options) => {
    assert.equal(url,"/api/map/discover");
    assert.deepEqual(JSON.parse(options.body),person.region);
    return response({region:person.region,people:[person,second]});
  });
  render(<MapView user={user} onOpenProfile={open} onMessage={speak} />);
  fireEvent.click(byButton("Usar região salva"));
  const show = await screen.findByRole("button",{name:"Abrir mapa da região"});
  assert.ok(!document.querySelector(".leaflet-container"));
  fireEvent.click(show);
  await waitFor(() => assert.ok(document.querySelector(".region-marker")), { timeout:3500 });
  fireEvent.click(document.querySelector(".region-marker"));
  fireEvent.click(byButton("@bruno"));
  assert.equal(open.mock.calls[0][0].id,"u2");
  fireEvent.change(screen.getByLabelText("Profissão"),{target:{value:"medica"}});
  assert.equal(screen.queryByRole("button",{name:"Conversar com Bruno"}),null);
  fireEvent.click(byButton("Conversar com Maria"));
  assert.equal(speak.mock.calls[0][0].id,"u1");
  fireEvent.change(screen.getByLabelText("Interesse"),{target:{value:"filmes"}});
  fireEvent.click(screen.getByLabelText("Estabelecimentos"));
  fireEvent.click(screen.getByLabelText("Interesses em comum"));
  fireEvent.change(screen.getByLabelText("Raio aproximado"),{target:{value:"5"}});
  assert.ok(byButton("Conversar com Maria"));
  fireEvent.click(byButton("Encerrar consulta"));
  assert.equal(document.querySelector(".leaflet-container"),null);
});

it("região por cidade mostra espaços, eventos e publicações e trata falha de rede",async () => {
  let available = false;
  vi.stubGlobal("fetch",async url => {
    if (!available) throw new Error("Rede indisponível");
    if (url === "/api/spaces/c/entries/e") return response({
      id:"e",spaceId:"c",kind:"event",city:"Natal",spaceName:"Cinema",text:"Sessão completa",startsAt:"2030-01-04T10:00:00Z",createdAt:"2026-01-04T10:00:00Z"
    });
    if (url.includes("/spaces/local?city=Natal")) return response([
      {kind:"community",id:"c",spaceId:"c",name:"Cinema"},
      {kind:"event",id:"e",spaceId:"c",name:"Sessão"},
    ]);
    return response({ people:[],places:[{id:"p",place:"Natal",username:"maria"}] });
  });
  render(<MapView user={user} />);
  fireEvent.change(screen.getByLabelText("Cidade ou região"),{target:{value:"Natal"}});
  fireEvent.click(byButton("Buscar na cidade"));
  await screen.findByText("Rede indisponível");
  available = true;
  fireEvent.click(byButton("Buscar na cidade"));
  assert.ok((await screen.findByText("Comunidade · Cinema")).href.endsWith("/?space=c"));
  assert.ok(screen.getByText("Evento · Sessão").href.endsWith("/?space=c"));
  assert.ok(screen.getByText("Natal · @maria").href.endsWith("/?post=p"));
  fireEvent.click(byButton("Detalhes do evento"));
  await screen.findByText("Sessão completa");
  assert.ok(screen.getByText("Salvar na agenda").href.startsWith("data:text/calendar"));
  fireEvent.click(byButton("Voltar à região"));
  assert.ok(byButton("Detalhes do evento"));
});

it("identidade profissional mostra dados, restringe consentimento de mapa e gerencia solicitações",async () => {
  function Editor() {
    const [form,setForm] = useState(user);
    return <>
      <ResumeFields form={form} setForm={setForm} />
      <VisibilityFields user={user} form={form} setForm={setForm} />
      <Resume profile={form} />
      <FollowRequests user={user} onUser={setForm} />
      <Proof user={form} onUser={setForm} />
    </>;
  }
  let approved = 0;
  vi.stubGlobal("fetch",async (path,{method,body}) => {
    if (path === "/api/me/identity-proof") return response({url:"https://verify.example.test/"});
    if (method === "PATCH") {
      approved = Number(JSON.parse(body).action === "approve");
      return response({ followers:approved });
    }
    return response([{...person,approved}]);
  });
  render(<Editor />);
  fireEvent.change(screen.getByLabelText("Tipo de perfil"), {target:{value:"creator"}});
  fireEvent.change(screen.getByLabelText("Tema do perfil"), {target:{value:"ink"}});
  for (const label of ["Status","Interesses","Portfólio","Formação acadêmica","Experiência profissional","Habilidades e competências"])
    fireEvent.change(screen.getByLabelText(label),{target:{value:"Campo "+label}});
  assert.ok(screen.getByText("Criador",{selector:"span"}));
  assert.ok(screen.getByText("Campo Portfólio",{selector:"p"}));
  assert.equal(screen.queryByLabelText(/Autorizar marcador/),null);
  fireEvent.change(screen.getByLabelText("Proteção por faixa etária"),{target:{value:"adult"}});
  fireEvent.click(screen.getByLabelText(/Autorizar marcador/));
  fireEvent.click(byButton("Solicitações para seguir"));
  fireEvent.click(await screen.findByRole("button",{name:"Aceitar"}));
  await screen.findByRole("button",{name:"Revogar"});
  fireEvent.click(screen.getByText("Verificação de identidade"));
  assert.equal(byButton("Gerar código de verificação").disabled,true);
  fireEvent.click(screen.getByLabelText(/Autorizo o uso/));
  fireEvent.click(byButton("Gerar código de verificação"));
  await screen.findByText(/Validar nome em/);
});

it("cartão digital reordena por arraste, salva ícones e mostra QR e contagens",async () => {
  const card = { title:"Loja", theme:"claro", description:"Produtos", published:true,
    links:[{ label:"Cliente",url:"https://example.org/" },{label:"Autor",url:"https://example.org/me"}],clicks:[1,0] };
  let saved;
  vi.stubGlobal("fetch",async (_path,options) => {
    if (options.method === "PUT") saved = JSON.parse(options.body);
    return response(saved || card);
  });
  render(<CardEditor user={{...user,publicProfile:true}} />);
  await screen.findByText("QR Code do cartão");
  assert.ok(screen.getByText(/1 clique/));
  const rows = document.querySelectorAll(".tree-editor-link");
  fireEvent.dragStart(rows[0],{ dataTransfer:{setData:vi.fn()} });
  fireEvent.drop(rows[1]);
  fireEvent.change(screen.getByLabelText("Ícone do link 1"),{target:{value:"shop"}});
  fireEvent.click(byButton("Salvar cartão"));
  await screen.findByText(/Cartão publicado/);
  assert.deepEqual(saved.links[0],{...card.links[1],icon:"shop"});
});

it("identidade é compartilhada via mensagem e QR sem repassar parâmetros privados",async () => {
  let sent;
  vi.stubGlobal("fetch",async (url,options) => {
    if (url === "/api/messages") sent = JSON.parse(options.body);
    return response(person);
  });
  window.history.replaceState(null,"","/?private=1");
  render(<ProfileShare username={user.username} Modal={({children}) => <section>{children}</section>} />);
  assert.ok(screen.getByText("QR Code do perfil"));
  fireEvent.change(screen.getByLabelText("Enviar perfil para"),{target:{value:"@maria"}});
  fireEvent.click(byButton("Enviar pelo chat"));
  await screen.findByText("Perfil enviado para @maria.");
  assert.deepEqual(sent,{to:"u1",text:"@meu\nhttp://localhost:5173/?profile=meu"});
});

it("rejeita GPS inválido, cancela a espera e descarta uma autorização tardia",async()=>{
  Object.defineProperty(window,"isSecureContext",{value:true,configurable:true});
  const callbacks=[];
  vi.stubGlobal("navigator",{geolocation:{getCurrentPosition:(ok,fail,opts)=>{
    assert.equal(opts.enableHighAccuracy,false);
    callbacks.push(ok);
  }}});
  for(const coords of [{latitude:91,longitude:0},{latitude:0,longitude:-181},{latitude:NaN,longitude:10},null]) {
    const pending=browserArea();
    callbacks.shift()({coords});
    await assert.rejects(pending,/inválida/);
  }
  const controller=new AbortController();
  const pending=browserArea(undefined,controller.signal);
  controller.abort();
  await assert.rejects(pending,{name:"AbortError"});
  callbacks.shift()({get coords(){assert.fail("não deve acessar uma posição após o cancelamento")}});
  const late=browserArea();
  const now=Date.now;
  try {
    Date.now=()=>now()+31000;
    callbacks.shift()({coords:{latitude:0,longitude:0}});
  } finally {Date.now=now;}
  await assert.rejects(late,/Não deu pra localizar/);
});
