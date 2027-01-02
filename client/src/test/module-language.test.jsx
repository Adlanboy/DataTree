import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { LoginHelp, Security } from "../Security.jsx";
import ChatSettings from "../ChatSettings.jsx";
import ChatSearch from "../ChatSearch.jsx";
import ChatAttachments from "../ChatAttachments.jsx";
import ChatFilePicker from "../ChatFilePicker.jsx";
import { ChatReport } from "../ChatReports.jsx";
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

test("troca de idioma não muda o texto da conversa, o filtro, o anexo ou o consentimento da denúncia",async()=>{
  const Modal=({children,title})=><section aria-label={title}>{children}</section>;
  const contact={id:"peer",name:"Cancelar"};
  const message={id:"m",sender_id:"peer",text:"Enviar",snippet:{match:"Enviar"}};
  const file={name:"Gravar áudio",id:"f",messageId:"m",previewKind:"audio",previewUrl:"/api/preview",size:100};
  const requests=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    if(url==="/api/files") return Response.json([file]);
    if(url.endsWith("/attachments/list")) return Response.json({files:[file]});
    requests.push([url,JSON.parse(options.body)]);
    return Response.json(url.endsWith("/search") ? {matches:[message]} : {});
  });
  const format=()=>"12";
  render(<LocaleProvider><LanguagePicker/>
    <ChatSearch Modal={Modal} contact={contact} user={{id:"me"}} formatDate={format}/>
    <ChatAttachments Modal={Modal} contact={contact} formatSize={format} formatDate={format}/>
    <ChatFilePicker Modal={Modal} formatSize={format}/>
    <ChatReport message={message} onClose={()=>{}} onFlash={()=>{}}/>
  </LocaleProvider>);
  fireEvent.change(await screen.findByLabelText("Filtrar meus arquivos"),{target:{value:"Gravar"}});
  fireEvent.change(screen.getByLabelText("Palavra ou trecho"),{target:{value:"Enviar"}});
  fireEvent.click(screen.getByRole("button",{name:"Buscar"}));
  await screen.findByText("Enviar",{selector:"mark"});
  fireEvent.click(screen.getByText("Denunciar mensagem"));
  fireEvent.change(screen.getByLabelText("Motivo da denúncia"),{target:{value:"Recebido"}});
  fireEvent.change(screen.getByLabelText("Frase da figurinha"),{target:{value:"Cancelar"}});
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert.equal(screen.getByLabelText("Filter my files").value,"Gravar");
  assert.equal(screen.getByLabelText("Sticker text").value,"Cancelar");
  assert.equal(screen.getByLabelText("Word or phrase").value,"Enviar");
  assert.ok(screen.getByRole("list",{name:"Results for Enviar"}));
  assert.ok(screen.getByText("Cancelar",{selector:"b"}));
  assert.ok(screen.getByText("Enviar",{selector:"mark"}));
  assert.ok(screen.getByRole("button",{name:/Listen Gravar áudio/}));
  assert.equal(screen.getByLabelText("Reason for report").value,"Recebido");
  assert.equal(screen.getByLabelText(/Also share/).checked,false);
  fireEvent.click(screen.getByRole("button",{name:"Submit report"}));
  assert.deepEqual(requests,[
    ["/api/messages/peer/search",{query:"Enviar"}],
    ["/api/messages/item/m/report",{details:"Recebido",includeText:false}],
  ]);
});

test("recuperar agendamento impedido exige nova data e preserva o rascunho atual",async()=>{
  const {ChatMore}=await import("../ChatTools.jsx");
  const requests=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    requests.push(options.method || "GET");
    return Response.json([{id:"job",text:"Falar depois",failed:1,send_at:"2025-01-01"}]);
  });
  render(<ChatMore contact={{id:"other"}} ttl={0}/>);
  fireEvent.click(screen.getByText("Agendar mensagem"));
  const copy=await screen.findByText("Copiar para novo agendamento");
  const draft=screen.getByRole("textbox",{name:"Mensagem agendada"});
  fireEvent.change(draft,{target:{value:"Rascunho"}});
  assert.equal(copy.disabled,true);
  fireEvent.change(draft,{target:{value:""}});
  fireEvent.click(copy);
  assert.equal(draft.value,"Falar depois");
  assert.equal(screen.getByLabelText("Data e hora locais").value,"");
  assert.equal(screen.getByText("Agendar").disabled,true);
  assert.deepEqual(requests,["GET"]);
});

test("atividade recente acompanha o idioma sem alterar dispositivos e eventos desconhecidos",async()=>{
  const events=[
    ["Novo acesso","New sign-in"],
    ["Sessão encerrada","Session ended"],
    ["Segundo fator ativado","Two-factor authentication enabled"],
    ["Segundo fator desativado","Two-factor authentication disabled"],
    ["Email confirmado","Email verified"],
    ["Senha recuperada","Password reset"],
    ["Google vinculado","Google account linked"],
    ["Google removido","Google account unlinked"],
    ["Chave de acesso criada","Passkey created"],
    ["Chave de acesso removida","Passkey removed"],
    ["Meu perfil","Meu perfil"],
    ["toString","toString"],
  ];
  vi.stubGlobal("fetch",async()=>Response.json({sessions:[],verified:true,
    events:events.map(([action])=>({at:100,action,device:"Novo acesso"}))}));
  render(<LocaleProvider><LanguagePicker/><Security user={{username:"ana"}}/></LocaleProvider>);
  fireEvent.click(screen.getByText("Segurança e dispositivos"));
  fireEvent.click(await screen.findByText("Atividade recente"));
  for (const [pt] of events) assert(screen.getByText((text)=>text.endsWith(" · "+pt+" · Novo acesso")));
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  for (const [,en] of events) assert(screen.getByText((text)=>text.endsWith(" · "+en+" · Novo acesso")));
});

test("troca durante a recuperação traduz o aviso local e mantém mensagens externas literais",async()=>{
  let finish;
  let calls=0;
  vi.stubGlobal("fetch",async url=>{
    if (url==="/api/auth/methods") return Response.json({email:true});
    assert.equal(url,"/api/auth/recover");
    if (++calls===1) return new Promise(resolve=>{finish=()=>resolve(new Response(null,{status:204}));});
    return Response.json({error:"Meu perfil"},{status:429});
  });
  render(<LocaleProvider><LanguagePicker/><LoginHelp form={{email:"test@example.org"}} otp=""/></LocaleProvider>);
  fireEvent.click(screen.getByText("Outras formas de acesso e ajuda"));
  fireEvent.click(await screen.findByText("Solicitar recuperação"));
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  finish();
  assert(await screen.findByText("If the email is eligible, a code will arrive shortly."));
  fireEvent.change(screen.getByLabelText("Language"),{target:{value:"pt-BR"}});
  assert(screen.getByText("Se o email for elegível, o código chegará em breve."));
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  fireEvent.click(screen.getByText("Request recovery code"));
  assert(await screen.findByText("Meu perfil"));
  assert.equal(calls,2);
});
