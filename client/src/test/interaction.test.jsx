import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { render, fireEvent, screen, within, waitFor } from "@testing-library/react";
import { Root, Post } from "../main.jsx";
import { vi } from "./mocks.js";

const visitor = { id: "viewer", name: "Vídeos", username: "viewer", publicProfile: true };
const post = {
  id: "new", content: "Configurações", author: { id: "a", name: "Mensagens", username: "hello" },
  createdAt: "2026-01-01T00:00:00Z", likes: 0, comments: 0,
};
function session() {
  localStorage.setItem("datatree_token", "test");
  const requests = [];
  vi.stubGlobal("fetch", async (path) => {
    requests.push(path);
    if (path === "/api/me") return Response.json(visitor);
    if (path === "/api/feed") return Response.json([post]);
    if (path === "/api/me/post-draft") return Response.json({ draft: null });
    if (path === "/api/posts/new/bookmark") return Response.json({ bookmarked: true });
    return Response.json([]);
  });
  return requests;
}

it("troca idioma no login e restaura a preferência na navegação, sem traduzir dados pessoais", async () => {
  const view = render(<Root />);
  await screen.findByText("Bem-vindo de volta.");
  const field = screen.getByPlaceholderText("Email");
  fireEvent.change(field, { target: { value: "first@example.org" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Idioma" }), { target: { value: "en" } });
  assert.ok(screen.getByText("Welcome back."));
  assert.equal(field.value, "first@example.org");
  assert.equal(document.documentElement.lang, "en");
  assert.equal(localStorage.getItem("datatree_language"), "en");
  view.unmount();
  session();
  render(<Root />);
  await screen.findByRole("heading", { name: "Your feed" });
  await screen.findByRole("navigation", { name: "Main navigation" });
  assert.ok(screen.getByPlaceholderText("Search DataTree…"));
  const postView = await screen.findByRole("article");
  assert.ok(within(postView).getByText("Mensagens"));
  assert.ok(within(postView).getByText("Configurações"));
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  await screen.findByRole("heading", { name: "Appearance" });
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), { target: { value: "pt-BR" } });
  assert.ok(screen.getByRole("heading", { name: "Aparência" }));
  assert.equal(document.documentElement.lang, "pt-BR");
});

it("puxar do início atualiza o feed sem descartar o editor ou acionar em arraste lateral", async () => {
  const calls = session();
  render(<Root />);
  const headline = await screen.findByRole("heading", { name: "Seu feed" });
  const input = screen.getByPlaceholderText("Compartilhe algo com sua rede…");
  await screen.findByRole("article");
  fireEvent.change(input, { target: { value: "não enviado" } });
  const first = () => calls.filter((path) => path === "/api/feed").length;
  const baseline = first();
  const touch = (clientX, clientY) => ({ touches: [{ clientX, clientY }], cancelable: true });
  for (const [node, x, y] of [[headline, 180, 140], [headline, 60, 45], [input, 60, 200]]) {
    fireEvent.touchStart(node, touch(60, 10));
    fireEvent.touchMove(node, touch(x, y));
    fireEvent.touchEnd(node);
  }
  assert.equal(first(), baseline);
  fireEvent.touchStart(headline, touch(60, 10));
  fireEvent.touchMove(headline, touch(61, 107));
  assert.ok(screen.getByText("Solte para atualizar"));
  fireEvent.touchEnd(headline);
  await waitFor(() => assert.equal(first(), baseline + 1));
  assert.equal(input.value, "não enviado");
});

it("menu contextual responde a toque demorado, clique direito e teclado com ação real de salvar", async () => {
  const requests = session();
  render(<Post post={post} currentUserId={visitor.id} onFlash={vi.fn()} />);
  const article = screen.getByRole("article");
  const pointer = (name, x) => fireEvent(article, Object.assign(new window.Event(name, { bubbles: true }),
    { isPrimary: true, pointerType: "touch", clientX: x, clientY: 40 }));
  const previous = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  try {
    pointer("pointerdown", 80);
    pointer("pointermove", 110);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.ok(!screen.queryByRole("dialog"));
    pointer("pointerdown", 80);
    const dialog = await screen.findByRole("dialog", { name: "Ações da publicação" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.ok(document.activeElement === article);
    fireEvent.contextMenu(article);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Fechar" }));
    fireEvent.keyDown(article, { key: "F10", shiftKey: true });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Salvar publicação" }));
    await screen.findByRole("button", { name: "Remover dos salvos" });
    assert.equal(requests.filter((url) => url === "/api/posts/new/bookmark").length, 1);
  } finally {
    if (previous) Object.defineProperty(document, "hidden", previous);
    else delete document.hidden;
  }
});
