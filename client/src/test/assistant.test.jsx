import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Assistant from "../Assistant.jsx";

const model={
  enabled:true,origin:"https://example.org",model:"modelo",used:0,daily:10,contacts:[],files:[],history:[],
  tasks:["ask","network","conversation","document","image"].map(key=>({key,label:key}))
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
