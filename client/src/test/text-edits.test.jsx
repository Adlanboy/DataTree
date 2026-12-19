import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import LibraryPanel from "../LibraryPanel.jsx";

const Modal=({children})=><div>{children}</div>;
const file={id:"note",name:"Nota.txt",username:"titular",mode:"edit",textEditable:true};
const info={used:0,limit:50,folders:[],favorites:[],duplicates:[],trash:[],grants:[],received:[]};
const panel=()=>render(<LibraryPanel Modal={Modal} files={[]} load={async()=>{}} fmtSize={String}/>);
const click=async name=>fireEvent.click(await screen.findByRole("button",{name}));

it("mantém o rascunho em falha de envio e permite retirar a proposta",async()=>{
  let offline=true,removed=false;
  vi.stubGlobal("fetch",async (url,opts)=>{
    if (url==="/api/library") return Response.json({...info,received:[file]});
    if (!opts.method) return Response.json({text:"Original",base:"v1"});
    if (offline) throw Error("Serviço indisponível");
    if (opts.method==="DELETE") {
      removed=url==="/api/library/received/note/text/proposal";
      return new Response(null,{status:204});
    }
    assert.deepEqual(JSON.parse(opts.body),{text:"Editado",base:"v1"});
    return Response.json({id:"proposal"});
  });
  panel();
  await click("Sugerir edição de TXT");
  const field=await screen.findByLabelText("Editar Nota.txt");
  fireEvent.change(field,{target:{value:"Editado"}});
  await click("Enviar proposta");
  assert.equal((await screen.findByRole("alert")).textContent,"Serviço indisponível");
  assert.equal(field.value,"Editado");
  offline=false;
  await click("Enviar proposta");
  await click("Retirar proposta");
  await waitFor(()=>assert.equal(removed,true));
  assert(await screen.findByRole("button",{name:"Sugerir edição de TXT"}));
});

it("titular confere as duas versões antes de aceitar",async()=>{
  let accepted=false;
  vi.stubGlobal("fetch",async (url,opts)=>{
    if (url==="/api/library") return Response.json({...info,edits:accepted?[]:[
      {fileId:"note",id:"proposal",name:"Nota.txt",username:"colega"}]});
    if (!opts.method) return Response.json({original:"Inicial",suggestion:"Revisado"});
    accepted=url==="/api/library/note/edits/proposal/accept" && opts.method==="POST";
    return new Response(null,{status:204});
  });
  panel();
  const compare=await screen.findByRole("button",{name:"Comparar textos"});
  assert.equal(screen.queryByRole("button",{name:"Aceitar como versão privada"}),null);
  fireEvent.click(compare);
  assert.equal((await screen.findByLabelText("Original")).value,"Inicial");
  assert.equal(screen.getByLabelText("Proposta").value,"Revisado");
  await click("Aceitar como versão privada");
  await waitFor(()=>assert.equal(accepted,true));
  await waitFor(()=>assert.equal(screen.queryByLabelText("Proposta"),null));
});
