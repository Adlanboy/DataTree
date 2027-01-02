import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import { localizeErrors } from "../src/i18n/errors.js";

test("a API negocia o idioma só de avisos conhecidos sem alterar campos privados ou o objeto original",async t=>{
  const app=express();
  const source=Object.freeze({error:"Conta não encontrada.",code:"MISSING",reason:"Conta não encontrada."});
  app.use(localizeErrors);
  app.get("/account",(_,res)=>res.status(404).json(source));
  app.get("/profile",(_,res)=>res.json(source));
  app.get("/custom",(_,res)=>res.status(400).json({error:"Conteúdo particular."}));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,"listening");
  const get=(path,lang)=>fetch("http://127.0.0.1:"+server.address().port+path,{headers:lang?{"Accept-Language":lang}:{}});
  const english=await get("/account","en-US,pt-BR;q=0.6");
  assert.equal(english.status,404);
  assert.equal(english.headers.get("content-language"),"en");
  assert.match(english.headers.get("vary"),/Accept-Language/);
  assert.deepEqual(await english.json(),{...source,error:"Account not found."});
  for (const lang of [undefined,"pt-BR","pt,en;q=0.5","fr","en;q=0"]) {
    const result=await get("/account",lang);
    assert.equal(result.headers.get("content-language"),"pt-BR");
    assert.deepEqual(await result.json(),source);
  }
  assert.deepEqual(await (await get("/profile","en")).json(),source);
  assert.deepEqual(await (await get("/custom","en")).json(),{error:"Conteúdo particular."});
});

test("validadores traduzem apenas modelos conhecidos sem interpretar campos de usuários",async()=>{
  const {englishFieldError}=await import("../src/i18n/fields.js");
  assert.equal(englishFieldError("Título: limite de 80 caracteres."),"Use no more than 80 characters for “Title”.");
  assert.equal(englishFieldError("Nome é obrigatório."),"Fill in “Name”.");
  assert.equal(englishFieldError("Mensagem deve ser um texto."),"Enter text for “Message”.");
  assert.equal(englishFieldError("Site: use uma URL http ou https válida."),"Use a valid HTTP or HTTPS URL for “Website”.");
  for (const unknown of ["constructor","Conteúdo pessoal","Nome é obrigatório. Texto","Nome: limite de -2 caracteres."])
    assert.equal(englishFieldError(unknown),undefined);
});
