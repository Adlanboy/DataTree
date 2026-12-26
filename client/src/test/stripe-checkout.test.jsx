import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import Spaces from "../Spaces.jsx";

test("revisão do checkout, abertura explícita do link de teste e retorno ao gratuito",async()=>{
  const plans={free:{name:"Gratuito",bytes:1024**3},plus:{name:"DataTree Plus",bytes:10*1024**3}};
  const checkout={prices:{free:0,plus:1500,unit:550}};
  const root="/api/spaces/account";
  const link="https://checkout.stripe.com/c/pay/cs_test_local";
  const calls=[];
  vi.stubGlobal("fetch",async(url,options)=>{
    if (url===root+"?passes=1"){
      const plan=checkout.order?.paid ? "plus":"free";
      return Response.json({stats:{},sandbox:true,plan,extraGiB:0,limit:plans[plan].bytes,plans,checkout});
    }
    calls.push([url,options.method]);
    if(url===root+"/checkout"){
      const body=JSON.parse(options.body);
      assert.deepEqual(body,{plan:"plus",extraGiB:0});
      checkout.order={...body,id:"order",cents:1500,deadline:Date.now()+3600000};
    }else if(url===root+"/checkout/order/verify"){
      if(!checkout.order.started){
        checkout.order.started=true;
        return Response.json({id:"order",url:link});
      }
      checkout.order.paid=true;
    }else if(url===root+"/checkout/order" && options.method==="DELETE") delete checkout.order;
    else throw Error("Rota inesperada");
    return new Response(null,{status:204});
  });
  render(<Spaces initialSpace="account" user={{username:"ana"}} onFlash={()=>{}}/>);
  async function click(name) {
    const button=await screen.findByRole("button",{name});
    await waitFor(()=>assert(!button.disabled));
    fireEvent.click(button);
  }
  await click("Revisar pedido de teste");
  await screen.findByText(/O Stripe receberá/);
  assert.deepEqual(calls,[[root+"/checkout","POST"]]);
  assert(!screen.queryByRole("button",{name:"Aplicar cota de teste"}));
  await click("Gerar link no Stripe de teste");
  const anchor=await screen.findByRole("link",{name:"Abrir Stripe em modo de teste"});
  assert.equal(anchor.href,link);
  assert.equal(anchor.rel,"noopener noreferrer");
  assert(screen.getByRole("heading",{name:"Gratuito · 1 GiB"}));
  await click("Verificar pagamento de teste");
  assert(await screen.findByRole("heading",{name:"DataTree Plus · 10 GiB"}));
  await click("Encerrar teste e voltar ao gratuito");
  assert(await screen.findByRole("heading",{name:"Gratuito · 1 GiB"}));
});
