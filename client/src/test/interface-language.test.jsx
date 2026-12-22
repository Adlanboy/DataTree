import React from "react";
import "./setup.js";
import {test} from "node:test";
import assert from "node:assert/strict";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {vi} from "./mocks.js";
import {LocaleProvider,LanguagePicker} from "../Locale.jsx";
import {SuggestText,ReviewText} from "../TextEdits.jsx";
import ImageAltField from "../ImageAltField.jsx";
import AccountExport from "../AccountExport.jsx";
import ConnectionCheck from "../ConnectionCheck.jsx";
import {NativeSettings} from "../native.jsx";

const mount=element=>render(<LocaleProvider><LanguagePicker/>{element}</LocaleProvider>);
const english=()=>fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
const click=name=>fireEvent.click(screen.getByRole("button",{name}));

test("a troca de idioma mantém o rascunho, o nome do arquivo e o texto enviado",async()=>{
  let body;
  vi.stubGlobal("fetch",async(_url,options)=>{
    if (options.method==="POST") {
      body=JSON.parse(options.body);
      return Response.json({id:"proposal"});
    }
    return Response.json({base:"snapshot",text:"Editar"});
  });
  mount(<SuggestText file={{id:"a",name:"Salvar"}} run={fn=>fn()}/>);
  click("Sugerir edição de TXT");
  const draft=await screen.findByLabelText("Editar Salvar");
  fireEvent.change(draft,{target:{value:"Proposta"}});
  english();
  assert.equal(screen.getByLabelText("Edit Salvar"),draft);
  assert.equal(draft.value,"Proposta");
  click("Send suggestion");
  await waitFor(()=>assert.deepEqual(body,{base:"snapshot",text:"Proposta"}));
  await screen.findByText("Withdraw suggestion");
});

test("a comparação e as descrições preservam o conteúdo nos dois idiomas",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({original:"Salvar",suggestion:"Editar"}));
  mount(<><ReviewText row={{fileId:"a",id:"b",username:"ana",name:"Original"}} run={fn=>fn()}/>
    <ImageAltField value="Ver versão atual" onChange={()=>{}}/></>);
  click("Comparar textos");
  await screen.findByDisplayValue("Salvar");
  english();
  assert.equal(screen.getByLabelText("Suggestion").value,"Editar");
  assert.equal(screen.getByLabelText("Original").value,"Salvar");
  assert.equal(screen.getByLabelText(/Image description/).value,"Ver versão atual");
});

test("o diagnóstico offline, o aviso Android e a exportação mudam sem requisições",t=>{
  window.Capacitor={isNativePlatform:()=>true,Plugins:{}};
  t.after(()=>{delete window.Capacitor;});
  const fetch=vi.fn();
  vi.stubGlobal("fetch",fetch);
  mount(<><ConnectionCheck online={false}/><AccountExport/><NativeSettings user={{id:"u"}}/></>);
  click("Testar conexão");
  english();
  assert.ok(screen.getByText(/You are offline/));
  assert.ok(screen.getByRole("button",{name:"Download my data"}));
  assert.ok(screen.getByRole("heading",{name:"Android notifications"}));
  assert.ok(screen.getByText(/System notifications are unavailable/));
  assert.equal(fetch.mock.calls.length,0);
});
