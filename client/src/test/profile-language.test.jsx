import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { FollowRequests, Proof, Resume } from "../ProfileIdentity.jsx";
import ProfileShare from "../ProfileShare.jsx";
import { CardEditor } from "../Cards.jsx";

const mount = child => render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
const change = (node,value) => fireEvent.change(node,{target:{value}});
const english = () => change(screen.getByLabelText("Idioma"),"en");
const portuguese = () => change(screen.getByLabelText("Language"),"pt-BR");
const click = name => fireEvent.click(screen.getByRole("button",{name}));
const user = {username:"anon",identity:{verified:true}};

test("só as conquistas conhecidas são traduzidas, mesmo se o portfólio repete o selo", () => {
  const identity = {kind:"creator",badges:["Trajetória completa","10 publicações","Salvar"],portfolio:"10 publicações"};
  mount(<Resume profile={{identity}}/>);
  english();
  assert.ok(screen.getByText("Complete professional history"));
  assert.ok(screen.getByText("10 posts"));
  assert.ok(screen.getByText("Salvar"));
  assert.ok(screen.getByText("10 publicações",{selector:"p"}));
  portuguese();
  assert.equal(screen.getAllByText("10 publicações").length,2);
});

test("aviso de compartilhamento usa o idioma atual mesmo durante o envio e mantém o destinatário",async () => {
  let resolve;
  const reply = new Promise(done => { resolve = done; });
  const calls = [];
  vi.stubGlobal("fetch",async (url,opts) => {
    calls.push([url,opts.body]);
    if (url === "/api/users/Salvar") return reply;
    return Response.json({});
  });
  mount(<ProfileShare username="teste" Modal={({children}) => <section>{children}</section>} />);
  change(screen.getByLabelText("Enviar perfil para"),"@Salvar");
  click("Enviar pelo chat");
  english();
  resolve(Response.json({username:"Salvar",id:"u1"}));
  await screen.findByText("Profile sent to @Salvar.");
  portuguese();
  assert.ok(screen.getByText("Perfil enviado para @Salvar."));
  assert.equal(calls.length,2);
  assert.deepEqual(JSON.parse(calls[1][1]),{to:"u1",text:"@teste\nhttp://localhost:5173/?profile=teste"});
});

test("solicitações e verificação mantêm os avisos locais traduzidos e a resposta externa intacta",async () => {
  let sent = 0;
  vi.stubGlobal("fetch",async (url,opts) => {
    if (url === "/api/me/identity-proof") return Response.json({verified:false});
    if (opts.method !== "POST") return Response.json([]);
    if (++sent === 1) return Response.json({});
    return Response.json({error:"Acesso atualizado."},{status:400});
  });
  mount(<><FollowRequests user={user}/><Proof user={user} onUser={()=>{}}/></>);
  click("Solicitações para seguir");
  await screen.findByText("Nenhum pedido ou acesso autorizado.");
  change(screen.getByLabelText("Usuário do perfil privado"),"@perfil");
  click("Pedir para seguir");
  await screen.findByText(/Se o perfil aceitar/);
  fireEvent.click(screen.getByText("Verificação de identidade"));
  click("Remover verificação");
  await screen.findByText("Verificação removida.");
  english();
  assert.ok(screen.getByText("Verification removed."));
  assert.ok(screen.getByText(/The profile will receive your request/));
  change(screen.getByLabelText("Private profile username"),"@outro");
  click("Request to follow");
  await screen.findByText("Acesso atualizado.");
  portuguese();
  english();
  assert.ok(screen.getByText("Acesso atualizado."));
  assert.equal(sent,2);
});

test("salvar cartão permite mudar o idioma sem nova gravação nem alteração do título",async () => {
  const draft = {title:"Salvar",description:"Editar",theme:"claro",published:false,links:[]};
  const calls = [];
  vi.stubGlobal("fetch",async (url,opts) => {
    calls.push(opts.method || "GET");
    return Response.json(draft);
  });
  mount(<CardEditor user={{...user,publicProfile:true}}/>);
  await screen.findByText("Salvar cartão");
  click("Salvar cartão");
  await screen.findByText("Rascunho salvo.");
  english();
  assert.ok(screen.getByText("Draft saved."));
  assert.equal(screen.getByLabelText("Title").value,"Salvar");
  assert.deepEqual(calls,["GET","PUT"]);
});
