import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProtectedVideo } from "../Videos.jsx";
import LibraryPanel from "../LibraryPanel.jsx";
import { UploadBatch } from "../LibraryTools.jsx";

const Modal = ({children}) => <div>{children}</div>;
const file = { id: "clip", name: "Aula.mp4", type: "video/mp4", streamable: true };

it("vídeo usa uma rota autenticada, permite velocidade e respeita economia de dados", async () => {
  const calls = [];
  localStorage.setItem("dt_save_data", "1");
  vi.stubGlobal("fetch", async (url, options) => {
    calls.push([url,options.method]);
    return Response.json({ url: "/api/files/clip/stream", compact: true, captions: true });
  });
  render(<ProtectedVideo file={file} autoPlay />);
  const player = await screen.findByLabelText(file.name);
  assert.equal(player.getAttribute("src"),"/api/files/clip/stream?quality=360");
  assert.equal(player.preload,"none");
  assert.equal(player.autoplay,false);
  assert(player.querySelector("track"));
  assert.deepEqual(calls,[["/api/files/clip/stream","POST"]]);
  fireEvent.change(screen.getByLabelText("Velocidade"), { target: { value: "1.5" } });
  assert.equal(player.playbackRate,1.5);
  fireEvent.change(screen.getByLabelText("Qualidade"), { target: { value: "original" } });
  assert.equal(player.getAttribute("src"), "/api/files/clip/stream");
});

it("a biblioteca persiste o favorito e recarrega a cota", async () => {
  const info = { used: 30, limit: 50, folders: [], favorites: [], duplicates: [], received: [], trash: [], grants: [] };
  vi.stubGlobal("fetch", async (url,options) => {
    if (url === "/api/library/clip/favorite") {
      assert.equal(options.method,"PUT");
      assert.equal(JSON.parse(options.body).favorite,true);
      info.favorites.push(file.id);
      return new Response(null,{status:204});
    }
    return Response.json(info);
  });
  render(<LibraryPanel Modal={Modal} files={[file]} selected={file} load={async () => {}} fmtSize={String} />);
  fireEvent.click(await screen.findByRole("button", { name: "Favoritar" }));
  assert(await screen.findByRole("button",{ name: "Remover dos favoritos" }));
  assert.equal(screen.getByRole("progressbar").value,30);
});

it("arrastar vários arquivos envia no máximo três simultaneamente", async () => {
  let inflight = 0, high = 0;
  const uploaded = vi.fn();
  vi.stubGlobal("fetch", async () => {
    high = Math.max(high, ++inflight);
    await new Promise((resolve) => setTimeout(resolve,10));
    inflight--;
    return Response.json({});
  });
  render(<UploadBatch Modal={Modal} fmtSize={String} initialFolder="" onUploaded={uploaded} />);
  fireEvent.drop(screen.getByText("Arraste arquivos para cá"), {
    dataTransfer: { files: Array.from({ length: 5 },(_,i) => new File(["Oi"], i + ".txt")) },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name:"Enviar arquivos" }));
  await waitFor(() => assert.equal(uploaded.mock.calls.length,1));
  assert.deepEqual(uploaded.mock.calls[0][0],{ sent:5, remaining:0 });
  assert.equal(high,3);
});

it("legendas geradas exigem autorização e uma revisão separada para serem publicadas", async () => {
  const info = { used: 30, limit: 50, folders: [], favorites: [], duplicates: [], received: [], trash: [], grants: [],videoEditing:true };
  const generated = "WEBVTT\n\n00:00.000 --> 00:02.000\nPrimeiro";
  const calls=[];
  vi.stubGlobal("fetch", async (url,options) => {
    if (url === "/api/library") return Response.json(info);
    if (!options.method) return Response.json({enabled:true,provider:"https://example.test"});
    calls.push([url,JSON.parse(options.body)]);
    return Response.json({captions:generated});
  });
  render(<LibraryPanel Modal={Modal} files={[file]} selected={file} load={async () => {}} fmtSize={String} />);
  fireEvent.click(await screen.findByText("Gerar legendas com ROOT AI"));
  const generate = screen.getByRole("button", {name:"Gerar transcrição com tempos"});
  assert(generate.disabled);
  fireEvent.click(screen.getByLabelText(/Autorizo o envio do áudio/));
  fireEvent.click(generate);
  const field = await screen.findByLabelText("Revisar WebVTT");
  assert.equal(field.value,generated);
  assert.deepEqual(calls,[["/api/assistant/video-captions",{fileId:"clip",provider:"https://example.test",consent:true}]]);
  const revised = generated.replace("Primeiro","Revisado");
  fireEvent.change(field,{target:{value:revised}});
  fireEvent.click(screen.getByRole("button",{name:"Aplicar e substituir legendas"}));
  await screen.findByText("Legendas atualizadas.");
  assert.deepEqual(calls[1],["/api/files/clip/captions",{captions:revised}]);
});
