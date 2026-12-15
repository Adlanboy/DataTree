import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import Spaces from "../Spaces.jsx";
import { ProtectedVideo } from "../Videos.jsx";

test("trocar idioma mantém o rascunho do espaço mesmo se o nome coincide com uma tradução",()=>{
  vi.stubGlobal("fetch",async()=>Response.json({}));
  render(<LocaleProvider><LanguagePicker/><Spaces user={{id:"a",username:"ana"}} initialSpace="new" onFlash={()=>{}}/></LocaleProvider>);
  fireEvent.change(screen.getByLabelText("Nome"),{target:{value:"Espaços"}});
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  assert.equal(screen.getByLabelText("Name").value,"Espaços");
  assert(screen.getByRole("button",{name:"Create space"}));
});

test("controles do vídeo usam inglês sem alterar o nome do arquivo",async()=>{
  localStorage.setItem("datatree_language","en");
  vi.stubGlobal("fetch",async()=>Response.json({url:"/api/files/abc/stream",compact:true}));
  render(<LocaleProvider><ProtectedVideo file={{id:"abc",name:"Vídeos",type:"video/mp4",streamable:true}}/></LocaleProvider>);
  assert(await screen.findByLabelText("Vídeos"));
  assert(await screen.findByLabelText("Speed"));
  assert(screen.getByLabelText("Quality"));
});
