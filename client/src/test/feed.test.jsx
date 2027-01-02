import React from "react";
import "./setup.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { FeedFilters } from "../FeedMutes.jsx";
import { ComposerOptions, FeedControls } from "../FeedOptions.jsx";
import { useFeedComposer, DraftControls } from "../PostDraft.jsx";
import { Gallery } from "../PostExtras.jsx";
import { Post } from "../main.jsx";

function mockApi(handler) {
  const calls = [];
  vi.stubGlobal("fetch", async (url, options) => {
    const call = { url: url.slice(4), method: options.method || "GET", body: options.body && JSON.parse(options.body) };
    calls.push(call);
    const payload = await handler(call);
    if (payload === null) return new Response(null, { status: 204 });
    return Response.json(payload);
  });
  return calls;
}
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const change = (node, value) => fireEvent.change(node, { target: { value } });
const author = { id: "owner", username: "owner", name: "Autor" };
const post = { id: "p", content: "#Biologia com @ana", author, likes: 1, comments: 0,
  createdAt: "2026-06-01T15:00:00.000Z", audience: "profile", reach: 4 };

it("respeita o aviso sensível, links de assunto e menção, votos e alcance restrito ao autor", async () => {
  const choices = [{ position: 0, votes: 0, label: "A" }, { position: 1, votes: 0, label: "B" }];
  const calls = mockApi(() => [{ ...choices[0], selected: true, votes: 1 }, choices[1]]);
  const scope = vi.fn(), open = vi.fn();
  render(<Post post={{ ...post, sensitive: true, poll: choices }} currentUserId="owner"
    onOpenProfile={open} onScope={scope} onFlash={vi.fn()} />);
  assert.equal(screen.queryByText("#Biologia"), null);
  click("Ver conteúdo");
  click("#Biologia");
  click("@ana");
  assert.equal(scope.mock.calls[0][0], "#Biologia");
  assert.equal(open.mock.calls[0][0].username, "ana");
  click("A 0");
  await screen.findByText("Enquete · 1 voto");
  assert.deepEqual(calls[0], { url: "/posts/p/vote", method: "PUT", body: { position: 0 } });
  click("Mais opções");
  assert.ok(screen.getByText(/Alcance · 4/));
});

it("autor destaca story, convida colaborador e cria citação sem copiar o conteúdo original", async () => {
  const calls = mockApi(({ url }) => {
    if (url.endsWith("highlight")) return { highlight: true };
    if (url.endsWith("collaboration")) return { username: "ana", id: "a", accepted: 0 };
    return {};
  });
  render(<Post post={{ ...post, storyUntil: new Date(Date.now() + 5000).toISOString() }}
    currentUserId="owner" onFlash={vi.fn()} />);
  click("Mais opções");
  click("Destacar permanentemente no perfil");
  await screen.findByText("Story em destaque");
  click("Mais opções");
  change(screen.getByPlaceholderText("@amigo"), "@ana");
  click("Convidar para colaborar");
  await waitFor(() => assert.ok(!screen.queryByPlaceholderText("@amigo")));
  click("Mais opções");
  assert.ok(screen.getByText("Remover @ana"));
  change(screen.getByLabelText("Repostar com comentário"), "Minha opinião");
  click("Publicar no meu perfil");
  await waitFor(() => assert.ok(!screen.queryByText("Publicar no meu perfil")));
  assert.deepEqual(calls[2], { url: "/posts", method: "POST", body: { content: "Minha opinião", quoteId: "p" } });
});

it("carrossel monta uma foto por vez e troca descrições com o teclado ou botão", () => {
  const Image = ({ imageAlt }) => <img alt={imageAlt} />;
  render(<Gallery imageAlt="Capa" Image={Image} post={{ file: { id: "one", type: "image/jpeg", previewUrl: "one" },
    images: [{ file: { id: "two" }, alt: "Interior" }] }} />);
  assert.ok(screen.getByAltText("Capa"));
  click("Próxima");
  assert.ok(screen.getByAltText("Interior"));
  assert.equal(screen.queryByAltText("Capa"), null);
  click("Anterior");
  assert.ok(screen.getByText("Foto 1 de 2"));
});

it("filtros gravam termos e restrições privadas, e deixam reverter", async () => {
  const calls = mockApi(({ url, method, body }) => {
    if (method === "GET") return { terms: [], restricted: [] };
    if (url.endsWith("filters")) return body;
    return method === "DELETE" ? [] : [{ id: "alice", username: "alice" }];
  });
  render(<FeedFilters onFlash={vi.fn()} />);
  click("Palavras ocultas e contas restritas");
  change(await screen.findByLabelText(/Ocultar textos/), "spam\nassédio");
  click("Salvar palavras ocultas");
  await waitFor(() => assert.equal(screen.getByPlaceholderText("@usuario").matches(":disabled"), false));
  change(screen.getByPlaceholderText("@usuario"), "@alice");
  click("Restringir conta");
  fireEvent.click(await screen.findByText("Remover restrição de @alice"));
  await waitFor(() => assert.ok(!screen.queryByText("Remover restrição de @alice")));
  assert.deepEqual(calls[1].body.terms, ["spam", "assédio"]);
  assert.equal(calls[3].url, "/me/feed-restrictions/alice");
});

it("tópicos, interesses, amigos e histórico refletem seleções do feed", async () => {
  const scope = vi.fn();
  const calls = mockApi(({ method }) => method === "GET"
    ? { friends: [], interests: [], trending: [{ topic: "livros", count: 3 }] } : null);
  render(<FeedControls scope="community" online onScope={scope} bump={vi.fn()} onFlash={vi.fn()} />);
  click("Em alta, interesses e melhores amigos");
  fireEvent.click(await screen.findByText("#livros · 3"));
  assert.equal(scope.mock.calls[0][0], "#livros");
  change(screen.getByLabelText(/Meus interesses/), "#livros #artes");
  click("Guardar interesses");
  await waitFor(() => assert.deepEqual(calls[1].body.topics, ["#livros", "#artes"]));
  change(screen.getByPlaceholderText("@usuario"), "@alice");
  click("Adicionar à lista");
  await waitFor(() => assert.ok(calls.some(({ body }) => body?.username === "@alice")));
  click("Histórico");
  assert.equal(scope.mock.calls.at(-1)[0], "history");
});

it("salvamento automático é opcional e preserva público, story e enquete entre gravação e postagem", async () => {
  function Composer() {
    const state = useFeedComposer(true, () => {});
    return <>
      <input aria-label="Texto" value={state.text} onChange={(event) => state.setText(event.target.value)} />
      <ComposerOptions compose={state} files={[]} />
      <DraftControls state={state.draft} canSave={!!state.text} publishing={state.publishing} />
      <button onClick={() => state.publish(() => {})}>Publicar</button>
    </>;
  }
  const calls = mockApi(({ method, body }) => method === "PUT" ? { draft: { ...body, revision: "rev" } } : { draft: null });
  render(<Composer />);
  change(screen.getByLabelText("Texto"), "Pergunta");
  change(screen.getByLabelText("Público"), "close");
  fireEvent.click(screen.getByLabelText(/Story por/));
  change(screen.getByLabelText(/Enquete/), "Sim\nNão");
  fireEvent.click(screen.getByLabelText(/Salvar automaticamente/));
  await screen.findByText("Editando o rascunho guardado.", {}, { timeout: 4000 });
  click("Publicar");
  await waitFor(() => assert.equal(screen.getByLabelText("Texto").value, ""));
  assert.equal(calls[1].body.options.audience, "close");
  assert.deepEqual(calls[2].body, { content: "Pergunta", fileId: null, audience: "close", story: true,
    poll: ["Sim","Não"], draftRevision: "rev" });
});

it("comentários podem ser curtidos, fixados e acompanhados de imagem da biblioteca", async () => {
  let liked = false, pinned = false;
  const calls = mockApi(({ url, method }) => {
    if (url.endsWith("/like")) { liked = true; return null; }
    if (url.endsWith("/pin")) { pinned = true; return null; }
    if (url === "/files") return [{ id: "gif", name: "meu.gif", type: "image/gif" }];
    if (method === "POST") return {};
    return [{ id: "c", text: "Oi", user: { id: "a", name: "Ana" }, liked, likes: liked ? 1 : 0, pinned }];
  });
  render(<Post post={post} currentUserId="owner" onFlash={vi.fn()} />);
  click("Comentários (0)");
  fireEvent.click(await screen.findByText("Curtir comentário · 0"));
  await screen.findByText("Descurtir comentário · 1");
  click("Fixar comentário");
  await screen.findByText("Fixado");
  click("Imagem ou GIF da biblioteca");
  change(await screen.findByRole("combobox"), "gif");
  change(screen.getByPlaceholderText("Escreva um comentário…"), "Imagem");
  click("Enviar");
  await waitFor(() => assert.deepEqual(calls.find((c) => c.method === "POST")?.body, { text: "Imagem", fileId: "gif" }));
});
