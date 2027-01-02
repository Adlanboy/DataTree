import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LocaleProvider, LanguagePicker } from "../Locale.jsx";
import { FeedControls, ComposerOptions } from "../FeedOptions.jsx";
import { Byline, PostTools, Gallery, CommentAttachment } from "../PostExtras.jsx";
import { DraftControls, useFeedComposer } from "../PostDraft.jsx";
import { Post } from "../pages/Feed.jsx";
import { vi } from "./mocks.js";

const click = name => fireEvent.click(screen.getByRole("button",{name}));
const change = (element,value) => fireEvent.change(element,{target:{value}});
const show = content => render(<LocaleProvider><LanguagePicker/>{content}</LocaleProvider>);
const toEnglish = () => change(screen.getByLabelText("Idioma"),"en");
const author = {id:"owner",name:"Enviar",username:"autor"};

test("a troca de idioma conserva interesses, hashtag, conta e resultados da consulta",async()=>{
  const get=vi.fn(async()=>Response.json({friends:[{id:"1",username:"Enviar"}],interests:["biblioteca"],trending:[{topic:"Salvar",count:2}]}));
  vi.stubGlobal("fetch",get);
  const onScope=vi.fn();
  show(<FeedControls scope="#Salvar" online onScope={onScope}/>);
  click("Em alta, interesses e melhores amigos");
  change(await screen.findByLabelText(/Meus interesses/),"#Salvar #Publicação");
  toEnglish();
  assert.equal(screen.getByLabelText(/My interests/).value,"#Salvar #Publicação");
  assert.ok(screen.getByText("Remove @Enviar"));
  click("#Salvar · 2");
  assert.equal(onScope.mock.calls[0][0],"#Salvar");
  assert.equal(get.mock.calls.length,1);
});

test("carrossel e rascunho mantêm nome, descrição e revisão ao alternar idioma",async()=>{
  const calls=[];
  vi.stubGlobal("fetch",async(url,init)=>{
    calls.push({url,body:init.body && JSON.parse(init.body)});
    if (init.method==="PUT") return Response.json({draft:{...JSON.parse(init.body),revision:"saved"}});
    return Response.json({draft:null});
  });
  const flash=vi.fn();
  function Editor(){
    const state=useFeedComposer(true,flash);
    return <>
      <input aria-label="Body" value={state.text} onChange={e=>state.setText(e.target.value)}/>
      <ComposerOptions compose={state} files={[{id:"f",type:"image/jpeg",name:"Enviar"}]} hasImage/>
      <DraftControls state={state.draft} canSave={!!state.text} publishing={state.publishing}/>
    </>;
  }
  show(<Editor/>);
  change(screen.getByLabelText("Body"),"Salvar");
  change(screen.getByLabelText(/Adicionar foto ao carrossel/),"f");
  change(screen.getByLabelText(/Enviar · texto alternativo/),"Publicação");
  toEnglish();
  assert.equal(screen.getByLabelText(/Enviar · alt text/).value,"Publicação");
  const button=screen.getByRole("button",{name:"Save draft"});
  await waitFor(()=>assert.equal(button.disabled,false));
  fireEvent.click(button);
  await screen.findByText("Editing your saved draft.");
  assert.equal(calls[1].body.content,"Salvar");
  assert.deepEqual(calls[1].body.options.images,[{id:"f",alt:"Publicação"}]);
  assert.equal(flash.mock.calls[0][0],"Draft saved to your account.");
});

test("ferramentas do autor e galeria preservam índice, texto, local e dados originais",()=>{
  const post={author,reach:1,place:"Publicação",quote:{id:"quoted",excerpt:"Salvar"},images:[
    {file:{id:"1",name:"primeira"}},{file:{id:"2",name:"Enviar"}},
  ]};
  show(<><Byline post={post}/><PostTools post={post} viewer="owner"/>
    <Gallery post={post} Image={({file})=><strong>{file.name}</strong>}/></>);
  click("Mais opções");
  click("Próxima");
  change(screen.getByLabelText("Repostar com comentário"),"Salvar");
  toEnglish();
  assert.equal(screen.getByLabelText("Repost with a comment").value,"Salvar");
  assert.ok(screen.getByText("Reach · 1 other account read this post"));
  assert.ok(screen.getByText("Photo 2 of 2"));
  assert.ok(screen.getByText("Enviar"));
  assert.ok(screen.getByText("Publicação"));
  assert.ok(screen.getByText("Salvar",{selector:"a"}));
  assert.equal(screen.getByRole("button",{name:"Next"}).disabled,true);
});

test("apenas os rótulos do post e do seletor de anexos mudam de idioma",async()=>{
  const post={author,id:"p",createdAt:"2026-02-05T15:00:00Z",pinned:true,content:"Escreva um comentário…",comments:0};
  vi.stubGlobal("fetch",async()=>Response.json([{id:"f",type:"image/png",name:"Excluir",visibility:"public"}]));
  show(<><Post post={post} currentUserId="owner" onFlash={vi.fn()}/><CommentAttachment/></>);
  click("Imagem ou GIF da biblioteca");
  await screen.findByText("Excluir · Acesso público");
  toEnglish();
  assert.ok(screen.getByText("Excluir · Public access"));
  assert.ok(screen.getByText("Pinned to profile"));
  const date = new Date(post.createdAt).toLocaleString("en",{ day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });
  assert.ok(screen.getByText(`@autor · ${date}`));
  assert.ok(screen.getByRole("button",{name:"Delete post"}));
  assert.ok(screen.getByText("Escreva um comentário…"));
  assert.ok(screen.getByText("Enviar"));
});
