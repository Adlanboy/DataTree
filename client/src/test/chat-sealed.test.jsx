import React from "react";
import "./setup.js";
import {test} from "node:test";
import {File as NativeFile} from "node:buffer";
import assert from "node:assert/strict";
import { vi } from "./mocks.js";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ChatSealed from "../ChatSealed.jsx";
import { generate, unlock, backupName, pinName, fingerprint } from "../chat-keys.js";

test("o painel só busca o anexo após solicitação e nunca salva uma cópia adulterada",async t=>{
  const phrase=crypto.randomUUID();
  const user={id:"a",username:"ana"},peer={id:"b",username:"bia"};
  const create=async id=>{
    const secret=await generate(id,phrase);
    localStorage.setItem(backupName(id),secret);
    return (await unlock(secret,phrase)).toPublic().armor();
  };
  const a=await create(user.id),b=await create(peer.id);
  localStorage.setItem(pinName("a","b"),await fingerprint(b));
  localStorage.setItem(pinName("b","a"),await fingerprint(a));
  const content="Conteúdo protegido",file=new NativeFile([content],"Memo.txt");
  const saved=[];
  let envelope,downloads=0,grants=0,closed=0;
  t.mock.method(window.HTMLAnchorElement.prototype,"click",function(){ saved.push(this.download); });
  vi.stubGlobal("fetch",async(url,opts)=>{
    if(url==="/api/messages/b/keys") return Response.json({mine:a,theirs:b});
    if(url==="/api/messages/a/keys") return Response.json({mine:b,theirs:a,supportsVisibility:true});
    if(url==="/api/messages/a/keys?messageId=m") {
      if (++grants===1) return Response.json({error:"Indisponível"},{status:404});
      return Response.json({mine:b,theirs:a,nonce:grants===2?"changed":envelope.nonce});
    }
    if(url==="/api/messages/b/sealed") {
      envelope=JSON.parse(opts.body);
      return Response.json({id:"m"});
    }
    if(url==="/api/messages/a/sealed/m/attachment") {
      downloads++;
      return Response.json({armored:downloads===1 ? "alterado" : envelope.attachment});
    }
    throw Error("Chamada inesperada");
  });
  const Modal=({children})=><div>{children}</div>;
  const click=async name=>fireEvent.click(await screen.findByRole("button",{name}));
  const open=async props=>{
    const view=render(<ChatSealed {...props} Modal={Modal} onSent={()=>{}}/>);
    fireEvent.change(await screen.findByLabelText("Frase secreta da chave"),{target:{value:phrase}});
    await click("Desbloquear nesta janela");
    return view;
  };
  const view=await open({user,peer});
  const input=await screen.findByLabelText("Anexo protegido opcional");
  fireEvent.change(input,{target:{files:[file]}});
  await click("Assinar, criptografar e enviar");
  await waitFor(()=>assert(envelope?.attachment));
  assert(!JSON.stringify(envelope).includes(content));
  view.unmount();
  await open({user:peer,peer:user,onClose:()=>closed++,message:{id:"m",sender_id:"a",receiver_id:"b",sealed:{
    ciphertext:envelope.ciphertext,nonce:envelope.nonce,
  }}});
  for (let i=0;i<2;i++) {
    await click("Verificar assinatura e abrir");
    await screen.findByText(/confirmar o acesso/);
    assert.equal(screen.queryByText(/Memo.txt/),null);
  }
  await click("Verificar assinatura e abrir");
  await screen.findByText(/Memo.txt/);
  assert.equal(downloads,0);
  await click("Verificar e salvar anexo");
  await screen.findByRole("alert");
  assert.equal(saved.length,0);
  await click("Verificar e salvar anexo");
  await waitFor(()=>assert.deepEqual(saved,["Memo.txt"]));
  assert.equal(downloads,2);
  const previous=Object.getOwnPropertyDescriptor(document,"visibilityState");
  try {
    Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});
    fireEvent(document,new Event("visibilitychange"));
    assert.equal(closed,1);
  } finally {
    if (previous) Object.defineProperty(document,"visibilityState",previous);
    else delete document.visibilityState;
  }
});

test("a janela protegida bloqueia ao voltar de uma suspensão após o prazo",async t=>{
  const now=Date.now();
  let clock=now,closed=0;
  t.mock.method(Date,"now",()=>clock);
  vi.stubGlobal("fetch",async()=>Response.json({mine:null,theirs:null}));
  const Modal=({children})=><div>{children}</div>;
  const view=render(<ChatSealed Modal={Modal} user={{id:"a"}} peer={{id:"b"}} onClose={()=>closed++}
    message={{expires_at:new Date(now+60000).toISOString()}}/>);
  clock+=59000;
  fireEvent(document,new Event("visibilitychange"));
  assert.equal(closed,0);
  clock+=1000;
  fireEvent(document,new Event("visibilitychange"));
  assert.equal(closed,1);
  view.unmount();
  fireEvent(document,new Event("visibilitychange"));
  assert.equal(closed,1);
});

test("trocar a frase valida a chave e só exporta a nova cópia cifrada pelo seletor Android",async t=>{
  const current=crypto.randomUUID(),next=crypto.randomUUID();
  const user={id:"a",username:"ana"},peer={id:"b",username:"bia"};
  const original=await generate(user.id,current);
  const pub=(await unlock(original,current)).toPublic().armor();
  const storage=backupName(user.id);
  localStorage.setItem(storage,original);
  const traffic=[],chunks=[];
  let picker="",closed=false;
  window.Capacitor={isNativePlatform:()=>true,Plugins:{DataTreeDocuments:{
    async create({name}){ picker=name; },
    async append({chunk}){ chunks.push(Buffer.from(chunk,"base64")); },
    async finish(){ closed=true; },
  }}};
  t.after(()=>{ delete window.Capacitor; });
  vi.stubGlobal("fetch",async(url,opts)=>{
    traffic.push([url,opts.body]);
    return Response.json({mine:pub,theirs:null});
  });
  render(<ChatSealed user={user} peer={peer} Modal={({children})=><div>{children}</div>}/>);
  const type=async (label,value)=>fireEvent.change(await screen.findByLabelText(label),{target:{value}});
  const button=async name=>screen.findByRole("button",{name});
  const click=async name=>fireEvent.click(await button(name));
  await type("Frase secreta da chave",current);
  await click("Desbloquear nesta janela");
  for (const phrase of [crypto.randomUUID(), current]) {
    await click("Alterar frase neste dispositivo");
    await type("Frase atual da chave",phrase);
    await type("Nova frase da chave",next);
    await type("Repita a nova frase","diferente");
    assert.equal((await button("Salvar nova frase")).disabled,true);
    await type("Repita a nova frase",next);
    await click("Salvar nova frase");
    if (phrase!==current) {
      await screen.findByText(/Não foi possível alterar a frase/);
      assert.equal(localStorage.getItem(storage),original);
    }
  }
  await screen.findByText(/Frase alterada neste dispositivo/);
  const updated=localStorage.getItem(storage);
  assert.notEqual(updated,original);
  assert.equal((await unlock(updated,next)).toPublic().armor(),pub);
  await assert.rejects(unlock(updated,current));
  assert.equal((await unlock(original,current)).toPublic().armor(),pub);
  await click("Baixar cópia protegida da chave privada");
  await waitFor(()=>assert.equal(closed,true));
  assert.equal(picker,"datatree-backup.asc");
  assert.equal(Buffer.concat(chunks).toString(),updated);
  assert.deepEqual(traffic,[["/api/messages/b/keys",undefined]]);
});

test("a proteção por inatividade considera apenas o painel e bloqueia o primeiro clique após suspensão",async t=>{
  let clock=Date.now(),closed=0,published=false;
  t.mock.method(Date,"now",()=>clock);
  vi.stubGlobal("fetch",async(_url,options)=>{
    if (options?.method==="PUT") published=true;
    return Response.json({mine:null,theirs:null});
  });
  const Modal=({children})=><div>{children}</div>;
  const view=render(<><button type="button">Fora</button>
    <ChatSealed Modal={Modal} user={{id:"idle"}} peer={{id:"b"}} onClose={()=>closed++}/></>);
  const input=await screen.findByLabelText("Frase secreta da chave");
  clock+=270000;
  fireEvent.input(input,{target:{value:crypto.randomUUID()}});
  clock+=40000;
  fireEvent(window,new Event("focus"));
  assert.equal(closed,0);
  clock+=240000;
  fireEvent.click(screen.getByText("Fora"));
  clock+=20000;
  fireEvent.click(screen.getByText("Criar e publicar chave pública"));
  assert.equal(closed,1);
  assert.equal(published,false);
  fireEvent(window,new Event("focus"));
  assert.equal(closed,1);
  view.unmount();
});
