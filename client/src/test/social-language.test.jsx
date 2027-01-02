import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LanguagePicker, LocaleProvider } from "../Locale.jsx";
import SavedPosts from "../SavedPosts.jsx";
import CommentThreads from "../CommentThreads.jsx";
import CommentShare from "../CommentShare.jsx";
import FeedMutes from "../FeedMutes.jsx";

const Modal = ({ title, children }) => <section role="dialog" aria-label={title}>{children}</section>;
const mount = child => render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
const change = (input, value) => fireEvent.change(input, { target: { value } });
const english = () => change(screen.getByLabelText("Idioma"), "en");
const portuguese = () => change(screen.getByLabelText("Language"), "pt-BR");
const click = async name => fireEvent.click(await screen.findByRole("button", { name }));
const user = { id: "u", name: "Conta" };

test("salvos mantém seleção, busca, nome livre e edição da coleção ao trocar idioma", async () => {
  const calls = [];
  vi.stubGlobal("fetch", async (url, opts) => {
    calls.push([url, opts.body]);
    if (url === "/api/bookmark-collections") return Response.json([{ id: "c", name: "Cancelar" }]);
    return Response.json({ posts: [{ id: "p", content: "Copiar link", collectionId: "c" }] });
  });
  mount(<SavedPosts user={user} Modal={Modal} PostComponent={({post}) => <p>{post.content}</p>} />);
  await screen.findAllByRole("option", { name: "Cancelar" });
  const filter = screen.getByRole("combobox", { name: "Ver coleção" });
  change(filter, "c");
  change(screen.getByRole("searchbox"), "Idioma");
  await click("Buscar");
  await screen.findByText("“Idioma”");
  await click("Gerenciar coleção");
  const draft = screen.getByLabelText("Nome da coleção");
  change(draft, "Editar comentário & Salvos");
  const previous = calls.length;
  english();
  assert.equal(screen.getByRole("combobox", {name:"View collection"}), filter);
  assert.equal(filter.value, "c");
  assert.equal(filter.selectedOptions[0].textContent, "Cancelar");
  assert.equal(screen.getByLabelText("Collection name"), draft);
  assert.equal(draft.value, "Editar comentário & Salvos");
  assert.equal(screen.getByRole("searchbox",{ name: "Search saved posts" }).value, "Idioma");
  assert.equal(screen.getByText("“Idioma”").parentElement.textContent, "Search for “Idioma” in Cancelar.");
  assert.ok(screen.getByText("Copiar link"));
  await click("Delete collection");
  assert.ok(screen.getByText(/Delete the collection “Cancelar”/));
  portuguese();
  await click("Voltar");
  assert.equal(screen.getByLabelText("Nome da coleção").value, "Editar comentário & Salvos");
  assert.equal(calls.length, previous);
  assert.deepEqual(JSON.parse(calls.at(-1)[1]), {query:"Idioma", collection:"c"});
});

test("comentários mantêm autor, texto, respostas e versão em edição", async () => {
  const saved = vi.fn();
  const text = "Compartilhar comentário";
  vi.stubGlobal("fetch", async (url,opts) => {
    assert.equal(url, "/api/posts/p/comments/root");
    assert.deepEqual(JSON.parse(opts.body), {text, editVersion:2});
    return Response.json({id:"root", text});
  });
  mount(<CommentThreads comments={[
    {id:"root", user, text:"Editar comentário", editVersion:2},
    {id:"r", parentId:"root", user:{id:"v", name:"Salvos"}, text:"Responder"},
  ]} postId="p" currentUserId="u" targetCommentId="root" targetCommentLabel="Comentário do link"
    onSaved={saved} Modal={Modal} />);
  await click("Ocultar 1 resposta");
  await click("Editar meu comentário");
  const draft = screen.getByRole("textbox", {name:"Editar comentário"});
  change(draft, text);
  english();
  assert.equal(screen.getByRole("textbox", {name:"Edit comment"}),draft);
  assert.equal(draft.value,text);
  assert.ok(screen.getByRole("group", {name:"Comment from the link"}));
  assert.ok(screen.getByRole("button", {name:"Reply to the comment by Conta"}));
  await click("View 1 reply");
  assert.ok(screen.getByText("Salvos"));
  assert.ok(screen.getByText("Responder"));
  await click("Save comment");
  await waitFor(()=>assert.equal(saved.mock.calls.length,1));
});

test("compartilhar traduz o estado sem alterar o endereço", async t => {
  const copy=vi.fn(async()=>{});
  const old=Object.getOwnPropertyDescriptor(navigator,"clipboard");
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:copy}});
  t.after(()=>{ if(old) Object.defineProperty(navigator,"clipboard",old); else delete navigator.clipboard; });
  mount(<CommentShare Modal={Modal} postId="Publicação" commentId="Conta" />);
  const link=screen.getByLabelText("Link do comentário");
  const original=link.value;
  await click("Copiar link");
  await screen.findByText("Link do comentário copiado.");
  english();
  assert.equal(screen.getByLabelText("Comment link"),link);
  assert.equal(link.value,original);
  assert.equal(copy.mock.calls[0][0],original);
  assert.equal(screen.getByRole("status").textContent,"Comment link copied.");
});

test("silenciados mantém perfis, termos e conta digitada sem consultas adicionais", async () => {
  const calls=[],flash=vi.fn();
  vi.stubGlobal("fetch", async (url,opts) => {
    calls.push([url,opts.body]);
    if(url==="/api/me/feed-mutes") return Response.json([{...user,username:"Idioma"}]);
    if(opts.method==="PUT") return Response.json(JSON.parse(opts.body));
    return Response.json({terms:["Conta"],restricted:[{id:"r",username:"Salvos"}]});
  });
  mount(<FeedMutes onFlash={flash} />);
  await click("Palavras ocultas e contas restritas");
  const field=await screen.findByLabelText(/Ocultar textos/);
  change(field,"Conta\nEditar comentário");
  change(screen.getByPlaceholderText("@usuario"),"@Compartilhar");
  english();
  assert.equal(screen.getByLabelText(/Hide posts and comments/),field);
  assert.equal(field.value,"Conta\nEditar comentário");
  assert.equal(screen.getByPlaceholderText("@username").value,"@Compartilhar");
  assert.ok(screen.getByText("Conta"));
  assert.ok(screen.getByRole("button",{name:"Show @Idioma in your feed again"}));
  assert.ok(screen.getByRole("button",{name:"Unrestrict @Salvos"}));
  assert.equal(calls.length,2);
  await click("Save hidden words");
  await waitFor(()=>assert.equal(flash.mock.calls[0][0],"Feed preferences updated."));
  assert.deepEqual(JSON.parse(calls[2][1]),{terms:["Conta","Editar comentário"]});
});
