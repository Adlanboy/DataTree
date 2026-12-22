import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { ChatStudio, TranscribeSentAudio } from "../ChatMedia.jsx";
import ChatFilePicker from "../ChatFilePicker.jsx";
import { ProtectedImage } from "../pages/Shared.jsx";

const Modal = ({children}) => <section>{children}</section>;
const mount = child => render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
const change = (label,value) => fireEvent.change(screen.getByLabelText(label),{target:{value}});
const english = () => change("Idioma","en");
const portuguese = () => change("Language","pt-BR");
const pick = (label,file) => fireEvent.change(screen.getByLabelText(label),{target:{files:[file]}});

test("o aviso de captura segue o idioma sem reabrir a câmera nem enviar mídia inválida",async t => {
  let deny;
  const camera = new Promise((_,reject) => { deny = reject; });
  const getUserMedia = vi.fn(() => camera);
  navigator.mediaDevices = { getUserMedia };
  t.after(() => { delete navigator.mediaDevices; });
  const send = vi.fn();
  mount(<ChatStudio mode="camera" ModeModal={Modal} onRecord={()=>{}} onSend={send} text="" />);
  english();
  deny(new Error("Permission denied"));
  await screen.findByText(/Could not start capture/);
  portuguese();
  assert.ok(screen.getByText(/Não foi possível iniciar a captura/));
  pick("Escolher da galeria",{type:"image/png",size:11*1024*1024});
  english();
  assert.ok(screen.getByText(/Select a media file up to 10 MB/));
  assert.equal(getUserMedia.mock.calls.length,1);
  assert.equal(send.mock.calls.length,0);
});

test("limite de anexo e erro de figurinha são locais e mantêm a frase e o erro externo",async () => {
  const choose = vi.fn();
  const api = vi.fn(async () => Response.json({error:"Copiar link"},{status:400}));
  vi.stubGlobal("fetch",api);
  mount(<ChatFilePicker Modal={Modal} onDeviceFile={choose}/>);
  await screen.findByText("Copiar link");
  pick("Escolher arquivo do aparelho",{size:50*1024*1024});
  fireEvent.click(screen.getByText("Criar figurinha"));
  change("Frase da figurinha","Usar figurinha");
  screen.getByLabelText("Prévia da figurinha").toBlob = callback => callback(null);
  fireEvent.click(screen.getByRole("button",{name:"Usar figurinha"}));
  english();
  assert.ok(screen.getByText("Choose a file under 50 MB."));
  assert.ok(screen.getByText("The browser could not create the sticker."));
  assert.ok(screen.getByText("Copiar link"));
  assert.equal(screen.getByLabelText("Sticker text").value,"Usar figurinha");
  assert.equal(choose.mock.calls.length,0);
  assert.equal(api.mock.calls.length,1);
});

test("falha ao consultar a transcrição acompanha o idioma sem reenvio de áudio",async () => {
  const api = vi.fn(async () => { throw new TypeError("offline"); });
  vi.stubGlobal("fetch",api);
  mount(<TranscribeSentAudio messageId="private"/>);
  fireEvent.click(screen.getByText("Transcrever meu áudio"));
  await screen.findByText(/Conexão interrompida/);
  english();
  assert.ok(screen.getByText("Connection interrupted. Check your quota before resending."));
  assert.equal(api.mock.calls.length,1);
  assert.equal(api.mock.calls[0][0],"/api/assistant/audio");
  assert.equal(api.mock.calls[0][1].body,undefined);
});

test("a prévia protege o texto alternativo e não baixa a imagem novamente ao traduzir o erro",async () => {
  const api = vi.fn(async () => new Response("invalid"));
  vi.stubGlobal("fetch",api);
  mount(<ProtectedImage file={{name:"private.jpg", previewUrl:"/api/files/a/preview"}} imageAlt="Ampliar imagem"/>);
  const image = await screen.findByRole("img",{name:"Ampliar imagem"});
  english();
  assert.equal(screen.getByRole("img",{name:"Ampliar imagem"}),image);
  fireEvent.error(image);
  assert.ok(screen.getByText("Could not display this image."));
  portuguese();
  assert.ok(screen.getByText("Não foi possível exibir esta imagem."));
  assert.equal(api.mock.calls.length,1);
});
