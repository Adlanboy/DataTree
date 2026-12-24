import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { Root } from "../main.jsx";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { Profile, PublicProfile } from "../pages/Profile.jsx";

const change = (node,value) => fireEvent.change(node,{target:{value}});
const english = () => change(screen.getByLabelText("Idioma"),"en");
const portuguese = () => change(screen.getByLabelText("Language"),"pt-BR");

test("falha de acesso acompanha o idioma sem reenviar o formulário nem traduzir a justificativa",async()=>{
  let attempts=0;
  vi.stubGlobal("fetch",async path=>{
    if (path!=="/api/auth/login") return Response.json({});
    if (++attempts===1) throw new TypeError("Failed to fetch");
    return Response.json({code:"ACCOUNT_SUSPENDED",error:"Conta",reason:"Meu perfil"},{status:403});
  });
  render(<Root/>);
  const email=await screen.findByPlaceholderText("Email");
  change(email,"local@example.org");
  fireEvent.submit(email.form);
  const alert=await screen.findByRole("alert");
  assert.equal(alert.textContent,"Não foi possível conectar ao DataTree.");
  english();
  assert.equal(alert.textContent,"Could not connect to DataTree.");
  assert.equal(email.value,"local@example.org");
  assert.equal(attempts,1);
  fireEvent.submit(email.form);
  await screen.findByText("Conta Meu perfil");
  portuguese();
  assert.ok(screen.getByText("Conta Meu perfil"));
  assert.equal(attempts,2);
});

test("uma mensagem recebida ao restaurar a sessão fica literal mesmo quando coincide com uma tradução",async()=>{
  localStorage.setItem("datatree_token","local");
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("fetch",async()=>Response.json({error:"Meu perfil"},{status:503}));
  render(<Root/>);
  assert.equal((await screen.findByRole("alert")).textContent,"Meu perfil");
  assert.ok(screen.getByRole("button",{name:"Try again"}));
});

test("perfil indisponível responde no idioma ativo mesmo se ele muda durante a consulta",async()=>{
  let done;
  const response=new Promise(resolve=>{done=resolve;});
  vi.stubGlobal("fetch",async path=>path==="/api/users/ana" ? response : Response.json([]));
  render(<LocaleProvider><LanguagePicker/><PublicProfile linked person={{username:"ana"}} currentUser={{id:"me"}}/></LocaleProvider>);
  english();
  done(Response.json({error:"Meu perfil"},{status:404}));
  const alert=await screen.findByRole("alert");
  assert.equal(alert.textContent,"Profile not found or private.");
  portuguese();
  assert.equal(alert.textContent,"Perfil não encontrado ou privado.");
});

test("aviso local de foto é traduzido com o formulário aberto e preserva o nome digitado",async()=>{
  vi.stubGlobal("fetch",async path=>Response.json(path.endsWith("/posts")?[]:{}));
  render(<LocaleProvider><LanguagePicker/><Profile user={{id:"me",username:"ana",name:"Ana",publicProfile:true}} onFlash={()=>{}}/></LocaleProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Editar perfil"}));
  change(screen.getByLabelText("Nome"),"Meu perfil");
  fireEvent.change(screen.getByLabelText("Escolher foto do dispositivo"),{target:{files:[new File(["abc"],"teste.txt",{type:"text/plain"})]}});
  const alert=await screen.findByRole("alert");
  assert.equal(alert.textContent,"Escolha uma foto JPG, PNG ou WebP.");
  english();
  assert.equal(alert.textContent,"Choose a JPG, PNG or WebP photo.");
  assert.equal(screen.getByLabelText("Name").value,"Meu perfil");
});
