import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Assistant from "../Assistant.jsx";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";

const model={
  enabled:true,origin:"https://example.org",model:"modelo",used:0,daily:10,contacts:[],files:[],history:[],
  tasks:["ask","network","conversation","document","image","organize","find","posts"].map(key=>({key,label:key}))
};
const send=()=>screen.getByRole("button",{name:"Enviar ao ROOT AI"});
const consent=()=>fireEvent.click(screen.getByLabelText(/Autorizo enviar/));
const change=(input,value)=>fireEvent.change(input,{target:{value}});

it("restabelece consentimento ao mudar dados e abre uma conexão local sem armazenar pessoas",async()=>{
  const submitted=[];
  const person={name:"Bia",username:"bia",id:"u1",role:"Engenheira",common:["React"]};
  const profile=vi.fn();
  vi.stubGlobal("fetch",async (_,options)=>{
    if (options.method==="POST") {
      submitted.push(JSON.parse(options.body));
      return Response.json({answer:"<b>texto</b>",people:[person]});
    }
    return Response.json(model);
  });
  render(<Assistant onOpenProfile={profile}/>);
  change(await screen.findByLabelText(/Como posso ajudar/),"network");
  consent();
  change(screen.getByRole("textbox"),"Design");
  assert(send().disabled);
  consent();
  fireEvent.click(screen.getByLabelText(/Guardar resposta/));
  assert(send().disabled);
  consent();
  fireEvent.click(send());
  assert(await screen.findByText("<b>texto</b>"));
  assert.deepEqual(submitted,[{operation:"network",fileId:null,contactId:null,question:"Design",
    consent:true,provider:model.origin,save:true}]);
  fireEvent.click(screen.getByRole("button",{name:/@bia/}));
  assert.deepEqual(profile.mock.calls,[[person]]);
  assert(send().disabled);
});

it("consentimento bilateral, troca de escopo, indisponibilidade de rede e nova tentativa manual",async()=>{
  const contact={id:"a",username:"ana",approved:false,allowed:true};
  const files=[{id:"doc",type:"text/plain",name:"nota.txt"}];
  let calls=0;
  vi.stubGlobal("fetch",async (_,options)=>{
    if (options.method==="POST") {
      calls++;
      throw new TypeError("offline");
    }
    return Response.json({...model,contacts:[contact],files});
  });
  render(<Assistant contactId="a"/>);
  const operation=await screen.findByLabelText(/Como posso ajudar/);
  assert(screen.getByText(/Falta autorização/));
  consent();
  assert(send().disabled);
  change(screen.getByRole("textbox"),"texto privado");
  change(operation,"document");
  assert.equal(screen.getByRole("textbox").value,"");
  consent();
  change(screen.getByLabelText(/Arquivo da biblioteca/),"doc");
  assert(send().disabled);
  assert(!screen.queryByLabelText(/Guardar resposta/));
  consent();
  fireEvent.click(send());
  assert.match((await screen.findByRole("alert")).textContent,/Conexão interrompida/);
  assert.equal(calls,1);
  assert(send().disabled);
  fireEvent.click(screen.getByText("Atualizar disponibilidade"));
  await waitFor(()=>assert(!screen.queryByRole("alert")));
  assert.equal(calls,1);
});

it("servidor sem provedor oculta o formulário e permite remover respostas anteriores",async()=>{
  let history=[{rowid:1,answer:"registro",provider:model.origin,at:Date.now()}];
  vi.stubGlobal("fetch",async (url,options)=>{
    if (url==="/api/assistant/history"&&options.method==="DELETE") {
      history=[];
      return new Response(null,{status:204});
    }
    return Response.json({...model,enabled:false,history});
  });
  render(<Assistant/>);
  assert(await screen.findByText("IA indisponível"));
  assert(!screen.queryByRole("textbox"));
  fireEvent.click(screen.getByText("Apagar respostas salvas"));
  await waitFor(()=>assert(!screen.queryByText("registro")));
  assert.equal(history.length,0);
});

it("proposta inicia sem seleção, requer revisão e trata mudanças concorrentes sem repetir o envio",async()=>{
  const moves=[{name:"Um.txt",from:"",to:"Projetos",bytes:12},{name:"Dois.txt",from:"Hoje",to:"Notas",bytes:25}];
  const applications=[];
  vi.stubGlobal("fetch",async (url,options)=>{
    if (url==="/api/assistant/organize") {
      applications.push(JSON.parse(options.body));
      if (applications.length===1) return Response.json({error:"Proposta expirada."},{status:409});
      return Response.json({moved:1});
    }
    if (options.method==="POST") return Response.json({moves,planId:"aprovacao"});
    return Response.json(model);
  });
  render(<Assistant/>);
  change(await screen.findByLabelText(/Como posso ajudar/),"organize");
  const confirm=()=>screen.getByRole("button",{name:/Confirmar movimentação/});
  const prepare=async()=>{
    await waitFor(()=>assert(!screen.getByLabelText(/Autorizo enviar/).disabled));
    consent();
    fireEvent.click(send());
    await screen.findByText("Revise as sugestões");
    await waitFor(()=>assert(!screen.getByRole("button",{name:"Descartar proposta"}).matches(":disabled")));
    assert(confirm().disabled);
    assert(screen.getByText("Projetos"));
    assert(screen.getByText("Sem pasta"));
  };
  await prepare();
  fireEvent.click(screen.getByText("Descartar proposta"));
  assert.equal(applications.length,0);
  await prepare();
  fireEvent.click(screen.getByLabelText(/Um.txt/));
  fireEvent.click(confirm());
  assert.match((await screen.findByRole("alert")).textContent,/expirada/);
  assert(!screen.queryByText("Revise as sugestões"));
  await prepare();
  fireEvent.click(screen.getByLabelText(/Dois.txt/));
  fireEvent.click(confirm());
  assert(await screen.findByText(/Arquivos movidos na biblioteca/));
  assert.deepEqual(applications,[0,1].map(i=>({planId:"aprovacao",selected:[i],confirm:true})));
});

it("a busca no feed apresenta a evidência local e remove resultados quando muda a consulta",async()=>{
  vi.stubGlobal("fetch",async (_,options)=>{
    if (options.method==="POST")
      return Response.json({concepts:["ônibus"],posts:[{id:"123",username:"grupo",excerpt:"Viaje de «ônibus»"}]});
    return Response.json({...model,tasks:[...model.tasks,{key:"feed",label:"Pesquisar publicações do feed"}]});
  });
  render(<Assistant/>);
  change(await screen.findByLabelText(/Como posso ajudar/),"feed");
  assert.equal(screen.queryByLabelText(/Guardar resposta/),null);
  change(screen.getByRole("textbox"),"transporte");
  consent();
  fireEvent.click(send());
  const link=await screen.findByRole("link",{name:/Abrir publicação/});
  assert.equal(link.getAttribute("href"),"/?post=123");
  assert.match(link.textContent,/«ônibus»/);
  assert(screen.getByText("Termos relacionados · ônibus"));
  await waitFor(()=>assert(!screen.getByRole("textbox").matches(":disabled")));
  change(screen.getByRole("textbox"),"outra busca");
  assert.equal(screen.queryByRole("link"),null);
  assert(send().disabled);
});

it("não oferece retenção das buscas nos arquivos e publicações da conta",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json(model));
  render(<Assistant/>);
  const select=await screen.findByLabelText(/Como posso ajudar/);
  for(const key of ["find","posts"]){
    change(select,key);
    assert.equal(screen.queryByLabelText(/Guardar resposta/),null);
    assert.ok(screen.getByText(/não fica no histórico/));
  }
});

it("a interface em inglês mantém nomes, domínio do consentimento e respostas intactos",async()=>{
  const {LocaleProvider}=await import("../Locale.jsx");
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("fetch",async()=>Response.json({...model,
    tasks:[{key:"ask",label:"Assistente pessoal"},{key:"document",label:"Resumir documento"}],
    files:[{id:"a",name:"Conversa",type:"text/plain"}],
    history:[{rowid:42,answer:"Arquivo da biblioteca",at:Date.now(),provider:model.origin}]}));
  render(<LocaleProvider><Assistant/></LocaleProvider>);
  const select=await screen.findByLabelText(/How can I help/);
  assert.ok(screen.getByRole("option",{name:"Personal assistant"}));
  change(select,"document");
  assert.ok(screen.getByRole("option",{name:"Conversa"}));
  assert.ok(screen.getByText("Arquivo da biblioteca"));
  assert.ok(screen.getByLabelText(/I agree to send.*example.org/));
  assert.ok(screen.getByRole("button",{name:"Send to ROOT AI"}).disabled);
});

it("traduz falhas locais sem reenviar solicitações nem alterar o texto digitado",async()=>{
  let attempts=0,requests=0;
  vi.stubGlobal("fetch",async(_,options)=>{
    if (options.method==="POST") {
      requests++;
      throw new TypeError("offline");
    }
    if (++attempts===1) throw new TypeError("offline");
    return Response.json(model);
  });
  render(<LocaleProvider><LanguagePicker/><Assistant/></LocaleProvider>);
  assert(await screen.findByText("IA indisponível"));
  fireEvent.click(screen.getByText("Atualizar disponibilidade"));
  change(await screen.findByRole("textbox"),"Meu perfil");
  consent();
  fireEvent.click(send());
  assert.match((await screen.findByRole("alert")).textContent,/Conexão interrompida/);
  change(screen.getByLabelText("Idioma"),"en");
  assert.match(screen.getByRole("alert").textContent,/Connection interrupted/);
  assert.equal(screen.getByRole("textbox").value,"Meu perfil");
  assert.equal(requests,1);
  assert.equal(attempts,2);
});
