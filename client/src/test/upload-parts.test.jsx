import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { UploadBatch } from "../LibraryTools.jsx";
import { partBytes } from "../upload-parts.ts";

const Modal = ({children}) => <div>{children}</div>;

it("pausa dentro do arquivo e retoma pela posição confirmada mesmo após perder uma resposta", async () => {
  const calls = [];
  let release, offset = 0, published;
  const uploaded = vi.fn();
  vi.stubGlobal("fetch", async (url, options) => {
    if (url.endsWith("/finish")) {
      published = JSON.parse(options.body);
      return Response.json({id:"arquivo"});
    }
    if (options.method === "POST") return Response.json({offset});
    calls.push([url, options.headers.get("Content-Type"), options.body.size]);
    offset += options.body.size;
    if (calls.length === 1) await new Promise(resolve => { release = resolve; });
    if (calls.length === 2) throw new TypeError("offline");
    return Response.json({offset});
  });
  render(<UploadBatch Modal={Modal} fmtSize={String} initialFolder="Estudos" onUploaded={uploaded}/>);
  const file = new File([new Uint8Array(2 * partBytes + 4)], "dados.bin");
  fireEvent.change(screen.getByLabelText("Selecionar arquivos"), {target:{files:[file]}});
  const click = name => fireEvent.click(screen.getByRole("button", {name}));
  click("Enviar arquivos");
  await waitFor(() => assert(release));
  click("Pausar envio");
  release();
  await screen.findByText("Envio pausado.", {exact:false});
  assert.equal(calls.length,1);
  assert(screen.getByText(partBytes + " recebidos pelo servidor"));
  click("Continuar envio");
  await screen.findByText("Não deu para confirmar o envio.", {exact:false});
  click("Continuar envio");
  await waitFor(() => assert(published));
  const prefix = calls[0][0].slice(0,-1);
  assert.match(prefix,/^\/api\/upload-parts\/[a-f0-9]{32}\/$/);
  assert.deepEqual(calls, [partBytes,partBytes,4].map((size,i) =>
    [prefix + i * partBytes,"application/octet-stream",size]));
  assert.equal(published.folder,"Estudos");
  assert.equal(published.visibility,"private");
  assert.deepEqual(uploaded.mock.calls.at(-1)[0],{sent:1,remaining:0});
});

it("só conclui o envio em partes após recibo válido da API", async () => {
  const {sendParts}=await import("../upload-parts.ts");
  const file=new File(["dados"],"dados.txt");
  const options={session:null,signal:new AbortController().signal,progress:()=>{},paused:()=>false};
  const send=()=>sendParts({file,key:"a".repeat(32)}, {}, options);
  for(const [replies,reason] of [
    [[{done:"true"}],/Posição/],
    [[{offset:"1"}],/Posição/],
    [[{offset:0},{offset:file.size+1}],/Parte não confirmada/],
    [[{offset:file.size},{}],/Envio não confirmado/],
  ]){
    vi.stubGlobal("fetch",async()=>Response.json(replies.shift()));
    await assert.rejects(send(),reason);
    assert.equal(replies.length,0);
  }
  vi.stubGlobal("fetch",async()=>Response.json({done:true}));
  assert.equal(await send(),true);
});
