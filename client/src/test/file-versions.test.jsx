import React from "react";
import "./setup.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import LibraryPanel from "../LibraryPanel.jsx";

it("guarda versões por arquivo, recupera após erro de rede e exige confirmação para apagar",async () => {
  const info={used:16,limit:48,folders:[],favorites:[],duplicates:[],trash:[],grants:[],received:[]};
  const a={id:"first",name:"Inicial.txt",type:"text/plain",createdAt:"2026-01-01",size:8};
  const files=[a,{...a,id:"second",name:"Final.txt"},{...a,id:"third",name:"Foto.png",type:"image/png"}];
  let rows=[],offline=true,reloaded=0;
  const actions=[];
  const path="/api/library/first/versions";
  vi.stubGlobal("fetch",async (url,opts) => {
    if (url === "/api/library") return Response.json(info);
    if (offline) throw Error("Sem conexão");
    if (!opts.method) return Response.json(rows);
    actions.push([url,opts.method]);
    if (url === path && JSON.parse(opts.body).sourceId === "second") {
      rows=[{id:"ver",name:"Final.txt",size:8,at:"2026-01-02"}];
      info.used+=8;
      return Response.json(rows);
    }
    if (opts.method === "DELETE") {
      rows=[];
      info.used-=8;
      return new Response(null,{status:204});
    }
    info.used+=8;
    return Response.json({});
  });
  render(<LibraryPanel Modal={({children}) => <div>{children}</div>} files={files} selected={a}
    load={async () => {reloaded++;}} fmtSize={String}/>);
  const click=async name=>fireEvent.click(await screen.findByRole("button",{name}));
  await click("Histórico de versões");
  assert.match((await screen.findByRole("alert")).textContent,/Sem conexão/);
  offline=false;
  await click("Histórico de versões");
  const select=await screen.findByLabelText("Conteúdo da versão");
  assert.equal(select.options.length,2);
  fireEvent.change(select,{target:{value:"second"}});
  await click("Guardar versão (0/20)");
  await waitFor(()=>assert.equal(screen.getByRole("progressbar").value,24));
  await click(/Restaurar versão de Final/);
  await waitFor(()=>assert.equal(screen.getByRole("progressbar").value,32));
  window.confirm=()=>false;
  await click(/Apagar versão de Final/);
  assert.equal(actions.length,2);
  window.confirm=()=>true;
  await click(/Apagar versão de Final/);
  assert(await screen.findByText("Sem versões guardadas."));
  await waitFor(()=>assert.equal(reloaded,3));
  assert.deepEqual(actions,[[path,"POST"],[path+"/ver/restore","POST"],[path+"/ver","DELETE"]]);
  fireEvent.change(screen.getByLabelText("Arquivo"),{target:{value:"third"}});
  assert.equal(screen.queryByLabelText("Conteúdo da versão"),null);
});
