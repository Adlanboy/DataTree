import LibraryPanel from "../LibraryPanel.jsx";
import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "./mocks.js";
import { LanguagePicker, LocaleProvider } from "../Locale.jsx";
import { Files } from "../pages/Library.jsx";
import FileVersions from "../FileVersions.jsx";

const sample = {
  id:"x", name:"Pasta", folder:"Acesso", description:"Somente eu", tags:"Arquivo",
  visibility:"public", size:14, type:"text/plain", previewUrl:"/api/files/x/preview",
  createdAt:"2026-01-01T18:00:00Z",
};
function library(handler, child=<Files onFlash={()=>{}} />) {
  vi.stubGlobal("fetch", async (url,options) => Response.json(await handler(url,options)));
  render(<LocaleProvider><LanguagePicker/>{child}</LocaleProvider>);
}
const change = (input,value) => fireEvent.change(input,{target:{value}});
const english = () => change(screen.getByLabelText("Idioma"),"en");
const portuguese = () => change(screen.getByLabelText("Language"),"pt-BR");
const click = async name => fireEvent.click(await screen.findByRole("button",{name}));

test("a escolha de arquivos sobrevive à troca de idioma e os dados de pasta não são traduzidos",async()=>{
  const writes=[];
  library((url,opts)=>{
    if (url==="/api/files") return [sample];
    assert.equal(url,"/api/files/batch/folder");
    writes.push(JSON.parse(opts.body));
    return {folder:"Idioma"};
  });
  await click("Selecionar arquivos");
  fireEvent.click(screen.getByRole("checkbox",{name:"Selecionar Pasta"}));
  english();
  assert.ok(screen.getByRole("checkbox",{name:"Select Pasta"}).checked);
  assert.equal(screen.getByRole("option",{name:"Public"}).value,"public");
  assert.equal(screen.getByRole("option",{name:"Acesso"}).value,"folder:Acesso");
  change(screen.getByLabelText("Search my files"),"sem resultado");
  assert.ok(screen.getByText("1 selected file is hidden by the filter."));
  await click("Move selected");
  change(screen.getByRole("combobox",{name:"Destination"}),"new:");
  change(screen.getByLabelText("New folder name"),"Idioma");
  portuguese();
  assert.equal(screen.getByLabelText("Nome da nova pasta").value,"Idioma");
  await click("Confirmar mudança de pasta");
  await waitFor(()=>assert.deepEqual(writes,[{ids:["x"],folder:"Idioma"}]));
});

test("a prévia mantém o texto original e alternar idioma não refaz a leitura ou perde a edição",async()=>{
  let reads=0;
  library(url=>{
    if (url==="/api/files") return [sample];
    assert.equal(url,sample.previewUrl);
    reads++;
    return {text:"Salvar alterações",truncated:true};
  });
  english();
  await click("Preview Pasta");
  assert.equal((await screen.findByLabelText("File contents")).textContent,"Salvar alterações");
  portuguese();
  assert.equal(screen.getByLabelText("Conteúdo do arquivo").textContent,"Salvar alterações");
  assert.equal(reads,1);
  await click("Fechar");
  await click("Editar Pasta");
  change(screen.getByLabelText("Nome do arquivo"),"Somente eu");
  english();
  const dialog=within(screen.getByRole("dialog",{name:"Edit file"}));
  assert.equal(dialog.getByLabelText("File name").value,"Somente eu");
  assert.equal(dialog.getByLabelText("Folder").value,"Acesso");
  assert.equal(dialog.getByLabelText("Access").value,"public");
});

test("o link conserva a validade e senha digitada e informa a revogação no idioma atual",async()=>{
  const writes=[];
  library((url,opts)=>{
    if (url==="/api/files") return [sample];
    assert.equal(url,"/api/files/x/share");
    if (opts.method==="POST") {
      writes.push(JSON.parse(opts.body));
      return {path:"/download/example",expiresAt:"2026-05-10T18:00:00Z"};
    }
    return {active:false};
  });
  await click("Compartilhar Pasta");
  change(await screen.findByLabelText("Senha opcional do link"),"Selecionar arquivos");
  change(screen.getByLabelText("Validade do próximo link"),"168");
  english();
  assert.equal(screen.getByLabelText("Optional link password").value,"Selecionar arquivos");
  await click("Create link");
  await screen.findByText("Link created.");
  assert.deepEqual(writes,[{hours:168,replace:false,password:"Selecionar arquivos"}]);
  assert.equal(screen.getByLabelText("Optional link password").value,"");
  portuguese();
  await click("Revogar link");
  await screen.findByText("Link revogado.");
  english();
  assert.ok(screen.getByText("Link revoked."));
  assert.equal(screen.queryByLabelText("Share address"),null);
});

test("o histórico altera rótulos e datas sem traduzir a versão nem consultar novamente",async()=>{
  const at="2026-05-10T18:00:00Z";
  const reads=[];
  library(url=>{
    reads.push(url);
    return [{id:"saved",name:"Atual",size:12,at}];
  },<FileVersions file={sample} files={[sample]} fmtSize={String} run={task=>task()}/>);
  await click("Histórico de versões");
  await screen.findByLabelText("Conteúdo da versão");
  english();
  assert.equal(screen.getByLabelText("Version contents").value,"x");
  assert.ok(screen.getByRole("button",{name:"Restore version of Atual · "+new Date(at).toLocaleString("en")}));
  assert.deepEqual(reads,["/api/library/x/versions"]);
});

test("renomear preserva caracteres especiais e o nome digitado ao trocar idioma",async()=>{
  const folder="Pasta $& {count}";
  library(()=>[{...sample,folder}]);
  await screen.findByRole("option",{name:folder});
  change(screen.getByRole("combobox",{name:"Pasta"}),"folder:"+folder);
  await click("Renomear pasta");
  change(screen.getByLabelText("Novo nome da pasta"),"Acesso");
  english();
  assert.ok(screen.getByText("1 of 1 file"));
  assert.ok(screen.getByText(/The folder “Pasta \$& \{count\}” contains 1 file\./));
  assert.equal(screen.getByLabelText("New folder name").value,"Acesso");
});

test("a biblioteca restaurada explica a nova autorização e aguarda uma escolha explícita",async()=>{
  const writes=[];
  library((url,options)=>{
    if(url==="/api/library") return {
      used:1,limit:100,favorites:[],duplicates:[],folders:[],grants:[],received:[],trash:[],
      replicas:{provider:"Local",ready:0,pending:writes.length,retrying:0,
        restored:!writes.length,accepted:!!writes.length,enabled:!!writes.length},
    };
    assert.equal(url,"/api/library/replicas");
    writes.push([options.method,JSON.parse(options.body)]);
    return {};
  },<LibraryPanel files={[]} fmtSize={String} load={()=>{}} Modal={({children})=>children}/>);
  fireEvent.click(await screen.findByText("Cópias automáticas privadas"));
  assert.ok(screen.getByText(/Após a restauração/));
  english();
  assert.ok(screen.getByText(/Backups are paused/));
  assert.deepEqual(writes,[]);
  await click("Allow and enable backups");
  await screen.findByRole("button",{name:"Turn off and delete copies"});
  assert.deepEqual(writes,[["PUT",{enabled:true}]]);
  assert.equal(screen.queryByText(/Backups are paused/),null);
});
