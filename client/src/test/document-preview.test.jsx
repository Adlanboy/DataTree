import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent } from "@testing-library/react";
import LibraryPanel from "../LibraryPanel.jsx";

const Modal = ({children}) => <div>{children}</div>;
const info = { used:30,limit:50,folders:[],favorites:[],duplicates:[],received:[],trash:[],grants:[] };
const open = file => render(<LibraryPanel Modal={Modal} files={[file]} selected={file} fmtSize={String} />);
it("tabelas locais escapam marcação e alternam de seção sem enviar o documento para indexação",async()=>{
  const calls=[];
  vi.stubGlobal("fetch",async url=>{
    calls.push(url);
    if (url==="/api/library") return Response.json(info);
    return Response.json({sections:[
      {title:"Resumo",blocks:[{kind:"table",columns:["Linha","A"],rows:[["2","<img src=x>"]]}]},
      {title:"Notas",blocks:[{kind:"paragraph",text:"Projetos"}]}
    ]});
  });
  open({id:"livro",type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",name:"Livro.xlsx"});
  fireEvent.click(await screen.findByRole("button",{name:"Ver documento"}));
  assert(await screen.findByRole("table",{name:"Resumo"}));
  assert(screen.getByText("<img src=x>"));
  assert.equal(screen.queryByRole("img"),null);
  fireEvent.click(screen.getByRole("button",{name:"Próxima"}));
  assert(await screen.findByText("Projetos"));
  assert(screen.getByRole("button",{name:"Próxima"}).disabled);
  assert.deepEqual(calls,["/api/library","/api/library/livro/document"]);
});
it("PDF recupera a leitura após queda, inclui modo texto e respeita a última página",async()=>{
  let requests=0;
  vi.stubGlobal("fetch",async url=>{
    if (url==="/api/library") return Response.json(info);
    if (!requests++) throw Error("Sem conexão");
    assert(url.endsWith("?text=1"));
    return Response.json({text:"Conteúdo da página"},{headers:{"X-Page-Count":"1"}});
  });
  open({id:"arquivo",type:"application/pdf",name:"Teste.pdf"});
  fireEvent.click(await screen.findByRole("button",{name:"Ver PDF"}));
  assert(await screen.findByRole("alert"));
  fireEvent.click(screen.getByRole("button",{name:"Modo texto"}));
  assert(await screen.findByText("Conteúdo da página"));
  assert(screen.getByRole("button",{name:"Próxima"}).disabled);
  assert(screen.getByRole("button",{name:"Anterior"}).disabled);
});
