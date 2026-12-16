import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { LoginHelp, Security } from "../Security.jsx";
import ChatSettings from "../ChatSettings.jsx";
import { Resume, VisibilityFields } from "../ProfileIdentity.jsx";
import Spaces from "../Spaces.jsx";
import { ProtectedVideo } from "../Videos.jsx";

test("trocar idioma mantém o rascunho do espaço mesmo se o nome coincide com uma tradução",()=>{
  vi.stubGlobal("fetch",async()=>Response.json({}));
  render(<LocaleProvider><LanguagePicker/><Spaces user={{id:"a",username:"ana"}} initialSpace="new" onFlash={()=>{}}/></LocaleProvider>);
  fireEvent.change(screen.getByLabelText("Nome"),{target:{value:"Espaços"}});
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert.equal(screen.getByLabelText("Name").value,"Espaços");
  assert(screen.getByRole("button",{name:"Create space"}));
});

test("controles do vídeo usam inglês sem alterar o nome do arquivo",async()=>{
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("fetch",async()=>Response.json({url:"/api/files/abc/stream",compact:true}));
  render(<LocaleProvider><ProtectedVideo file={{id:"abc",name:"Vídeos",type:"video/mp4",streamable:true}}/></LocaleProvider>);
  assert(await screen.findByLabelText("Vídeos"));
  assert(await screen.findByLabelText("Speed"));
  assert(screen.getByLabelText("Quality"));
});

test("proteção de menores preserva o tipo de conta, vínculos e nomes ao mudar o idioma",async()=>{
  const identity={kind:"creator",portfolio:"Habilidades e competências",location:{age:"minor"}};
  vi.stubGlobal("fetch",async()=>Response.json({
    restrictedContacts:true,policy:"following",blocked:[{id:"b",username:"Papel"}],receipts:false,activity:false,
  }));
  render(<LocaleProvider>
    <LanguagePicker/>
    <VisibilityFields user={{identity}} form={{identity}}/>
    <Resume profile={{identity}}/>
    <ChatSettings/>
  </LocaleProvider>);
  const policy=await screen.findByLabelText("Quem pode te mandar mensagens");
  fireEvent.change(policy,{target:{value:"none"}});
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert(screen.getByRole("combobox",{name:"Age-based protection"}).disabled);
  assert(screen.getByText(/Saving will remove your region/));
  assert(screen.getByText(/Under-18 protection is on/));
  assert.equal(screen.getByLabelText("Who can message you").value,"none");
  assert.deepEqual([...policy.options].map(o=>o.value),["following","none"]);
  assert(screen.getByText("Creator"));
  assert(screen.getByText("Habilidades e competências"));
  assert(screen.getByRole("button",{name:"Unblock @Papel"}));
});

test("ajuda de acesso mantém o código digitado e só carrega o Google por ação do usuário",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({passkeys:true,email:true,google:"local-test"}));
  render(<LocaleProvider><LanguagePicker/><LoginHelp form={{email:"test@example.com"}} otp=""/></LocaleProvider>);
  fireEvent.click(screen.getByText("Outras formas de acesso e ajuda"));
  const code=await screen.findByLabelText("Código do email");
  fireEvent.change(code,{target:{value:"123456"}});
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert.equal(screen.getByLabelText("Email code").value,"123456");
  assert(screen.getByRole("button",{name:"Sign in with a passkey"}));
  assert(screen.getByRole("button",{name:"Request recovery code"}));
  assert(screen.getByRole("button",{name:"Load Google sign-in"}));
  const selector='script[src*="accounts.google.com"]';
  assert(!document.querySelector(selector));
  const id={initialize:vi.fn(),renderButton:(node,options)=>node.append(options.locale)};
  window.google={accounts:{id}};
  try {
    fireEvent.click(screen.getByRole("button",{name:"Load Google sign-in"}));
    const script=document.querySelector(selector);
    fireEvent.load(script);
    assert(await screen.findByText("en"));
    fireEvent.change(screen.getByLabelText("Language"),{target:{value:"pt-BR"}});
    assert(screen.getByText("pt_BR"));
    assert.equal(document.querySelector(selector),script);
    assert.equal(id.initialize.mock.calls.length,1);
  } finally { delete window.google; }
});

test("a ação irreversível mantém a palavra de confirmação literal exigida pela API",async()=>{
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("fetch",async()=>Response.json({sessions:[],events:[],verified:true}));
  render(<LocaleProvider><Security user={{username:"Papel"}}/></LocaleProvider>);
  fireEvent.click(screen.getByText("Security and devices"));
  fireEvent.change(await screen.findByLabelText("Current password"),{target:{value:"test"}});
  fireEvent.click(screen.getByText("Delete my account"));
  const confirmation=screen.getByLabelText("Type EXCLUIR @Papel");
  const button=screen.getByRole("button",{name:"Delete permanently"});
  fireEvent.change(confirmation,{target:{value:"DELETE @Papel"}});
  assert(button.disabled);
  fireEvent.change(confirmation,{target:{value:"EXCLUIR @Papel"}});
  assert(!button.disabled);
});

test("consulta de recurso mostra a decisão do titular e descarta resposta ao mudar de conta",async()=>{
  let finish,query=0;
  const reply=()=>Response.json({appeal:{createdAt:100,reviewedAt:200,decision:"Decisão particular"}});
  vi.stubGlobal("fetch",async(url,options)=>{
    if (url==="/api/auth/methods") return Response.json({});
    assert.equal(url,"/api/auth/appeal/status");
    assert.deepEqual(JSON.parse(options.body),{email:"a@example.org",password:"test",otp:"123456"});
    if (++query===1) return reply();
    return new Promise(resolve=>{finish=()=>resolve(reply());});
  });
  const help=email=><LoginHelp form={{email,password:"test"}} penalty otp="123456"/>;
  const {rerender}=render(help("a@example.org"));
  const button=screen.getByRole("button",{name:"Consultar último recurso"});
  fireEvent.click(button);
  assert(await screen.findByText("Decisão particular"));
  fireEvent.click(button);
  assert(!screen.queryByText("Decisão particular"));
  rerender(help("b@example.org"));
  finish();
  const {waitFor}=await import("@testing-library/react");
  await waitFor(()=>assert(!button.matches(":disabled")));
  assert(!screen.queryByText("Decisão particular"));
});

test("painel Dev só consulta métricas ao abrir e permite recuperar uma falha de rede",async()=>{
  let count=0;
  vi.stubGlobal("fetch",async url=>{
    if (url==="/api/appeals") return Response.json([]);
    if (url==="/api/operations") {
      if (!count++) throw Error("Sem rede");
      return Response.json({uptimeSeconds:90,requests:101,pending:2,serverErrors:1,interrupted:0,limited:0,
        rssBytes:10485760,loopP99ms:50,flags:{assistant:false,calls:true,signup:false},
        recent:[{id:"ref-unica",status:503,method:"GET",route:"/api/assistant",at:1000,ms:1}]});
    }
    return Response.json({sessions:[],events:[],verified:true});
  });
  render(<Security user={{title:"dev",username:"admin"}}/>);
  fireEvent.click(screen.getByText("Segurança e dispositivos"));
  const button=await screen.findByText("Operação do servidor");
  assert.equal(count,0);
  fireEvent.click(button);
  await screen.findByText("Sem rede");
  fireEvent.click(screen.getByText("Atualizar métricas"));
  await screen.findByText("ref-unica");
  assert(screen.getByText("10 MiB"));
  assert(screen.getByText("503 · GET /api/assistant"));
});
