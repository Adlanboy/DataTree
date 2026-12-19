import React from "react";
import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import ChatSettings from "../ChatSettings.jsx";

it("conta protegida pode recusar todo contato sem habilitar atividade ou leitura",async()=>{
  const saved=[];
  vi.stubGlobal("fetch",async(_url,options)=>{
    if(options.method==="PATCH") saved.push(JSON.parse(options.body));
    return Response.json({restrictedContacts:true,blocked:[],receipts:false,activity:false,policy:saved.at(-1)?.policy??"following"});
  });
  render(<ChatSettings onFlash={()=>{}}/>);
  const select=await screen.findByRole("combobox");
  assert.deepEqual([...select.options].map(item=>item.value),["following","none"]);
  for(const input of screen.getAllByRole("checkbox")) assert.ok(input.disabled&&!input.checked);
  fireEvent.change(select,{target:{value:"none"}});
  fireEvent.click(screen.getByText("Salvar privacidade"));
  await waitFor(()=>assert.deepEqual(saved,[{policy:"none",receipts:false,activity:false}]));
});
