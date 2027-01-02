import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import Moderation from "../Moderation.jsx";
import { ReportDialog } from "../Reports.jsx";
import NotificationPreferences from "../NotificationPreferences.jsx";
import InstallApp from "../InstallApp.jsx";

const show = child => render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
const change = (field, value) => fireEvent.change(screen.getByLabelText(field),{target:{value}});
const english = () => change("Idioma","en");
const button = name => screen.getByRole("button",{name});

test("a denúncia conserva o motivo, os detalhes e o aviso de privacidade ao mudar o idioma",async()=>{
  const send = vi.fn(async()=>Response.json({}));
  vi.stubGlobal("fetch",send);
  const Modal=({title,children})=><section aria-label={title}>{children}</section>;
  show(<ReportDialog post={{id:"p"}} comment={{id:"c"}} Modal={Modal} onSent={()=>{}}/>);
  change("Motivo","other");
  change("Detalhes obrigatórios","Mensagens");
  english();
  assert(screen.getByRole("region",{name:"Report comment"}));
  assert(screen.getByText(/Only moderators can read your report/));
  assert.equal(screen.getByLabelText("Reason").value,"other");
  assert.equal(screen.getByLabelText("Details (required)").value,"Mensagens");
  fireEvent.click(button("Submit report"));
  await waitFor(()=>assert.equal(send.mock.calls.length,1));
  const [url,options]=send.mock.calls[0];
  assert.equal(url,"/api/posts/p/comments/c/report");
  assert.deepEqual(JSON.parse(options.body),{category:"other",details:"Mensagens"});
});

test("a fila mantém o teor da denúncia, os dados do perfil e os limites de staff em inglês",async()=>{
  const send=vi.fn(async path=>{
    if (path.startsWith("/api/moderation/users?")) return Response.json([
      {id:"a",title:"usuario",username:"conta",name:"Enquete"},
    ]);
    if(path==="/api/moderation/log") return Response.json([
      {id:"entry",actor:"eu",target:"conta",action:"suspend",reason:"Comentários",created_at:"2026-07-01T12:00:00Z"},
    ]);
    if(path==="/api/moderation/reports") return Response.json([
      {kind:"comment",id:"c",author:"conta",canReview:false,excerpt:null,count:1,
        reports:[{category:"harassment",details:"Curtidas"}]},
    ]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch",send);
  show(<Moderation user={{id:"eu",title:"staff"}} onFlash={()=>{}}/>);
  await screen.findByText("Enquete");
  change("Motivo da ação","Aplicativo");
  const requests=send.mock.calls.length;
  english();
  assert(screen.getByText("Enquete"));
  assert(screen.getByText("Comentários"));
  assert(screen.getByText("Curtidas"));
  assert(screen.getByText("Harassment or abuse"));
  assert(screen.getByText(/Suspension ·/));
  assert(screen.getByText(/This profile is private/));
  assert(screen.getByText(/Your role does not allow/));
  assert.equal(screen.getByLabelText("Reason for action").value,"Aplicativo");
  assert.equal(button("Suspend").disabled,false);
  for(const name of ["Ban","Grant staff role","Remove comment"])
    assert.equal(screen.queryByRole("button",{name}),null);
  assert.equal(send.mock.calls.length,requests);
});

test("mudança de idioma preserva preferências de notificação sem salvar nem abrir a instalação",async()=>{
  const prompt=vi.fn(), flash=vi.fn();
  const prefs={like:true,comment:true,repost:true,follow:true,message:true};
  const send=vi.fn(async (_path,options)=>Response.json({...prefs,...JSON.parse(options.body || "{}")}));
  vi.stubGlobal("fetch",send);
  show(<><NotificationPreferences onFlash={flash}/><InstallApp state={{available:true,prompt}}/></>);
  fireEvent.click(await screen.findByLabelText("Mensagens"));
  english();
  assert.equal(send.mock.calls.length,1);
  assert.equal(prompt.mock.calls.length,0);
  assert.equal(screen.getByLabelText("Messages").checked,false);
  assert(screen.getByText(/messages still reach your chats/));
  fireEvent.click(button("Save notifications"));
  await waitFor(()=>assert.equal(flash.mock.calls[0]?.[0],"Notification preferences saved."));
  assert.deepEqual(JSON.parse(send.mock.calls[1][1].body),{message:false});
  fireEvent.click(button("Install DataTree"));
  assert.equal(prompt.mock.calls.length,1);
});

test("a falha de preferências e o estado de instalação mudam de idioma sem repetir a consulta",async()=>{
  const fetch=vi.fn(async()=>Response.json({}));
  vi.stubGlobal("fetch",fetch);
  show(<><NotificationPreferences/><InstallApp state={{status:"Confirmação recebida pelo navegador."}}/></>);
  await screen.findByText("Não deu pra carregar as preferências de notificação.");
  english();
  assert(screen.getByText("Could not load notification preferences."));
  assert(screen.getByText("The browser received your confirmation."));
  assert(button("Try again"));
  assert.equal(fetch.mock.calls.length,1);
});
