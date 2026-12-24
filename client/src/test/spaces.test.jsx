import React from "react";
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "./mocks.js";
import Spaces from "../Spaces.jsx";
import { LanguagePicker, LocaleProvider } from "../Locale.jsx";
import { CreatorPanel, calendarFile } from "../SpaceTools.jsx";

const id = "3c210f81-9ff0-43ad-b772-a95fab17aae1";
const user = { id: "a", username: "ana", publicProfile: true };
const group = {
  id, owner: user, name: "Projeto Água", kind: "group", public: false,
  member: true, mine: true, participants: [user], entries: [],
};
const account = { sandbox: true, stats: { posts: 2 }, plan: "free", plans: { free: { name: "Gratuito" } }, limit: 1024 ** 3 };
const button = (name) => screen.getByRole("button", { name });
function setup(handler, initialSpace) {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  const flash = vi.fn();
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/spaces/account" || url === "/api/spaces/account?passes=1") return Response.json(account);
    const path = url.split("?")[0];
    const result = await handler(path, options.method || "GET", options.body && JSON.parse(options.body));
    if (result instanceof Response) return result;
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
  });
  render(<Spaces user={user} onFlash={flash} initialSpace={initialSpace} />);
  return flash;
}

test("new private group and retry after connection loss preserve the message and receipt", async () => {
  const sent = [];
  const created = [];
  setup((path, method, body) => {
    if (path === "/api/spaces") {
      created.push(body);
      return { id };
    }
    if (path.endsWith("/entries")) {
      sent.push(body);
      if (sent.length === 1) throw Error("offline");
      return { id: "m1" };
    }
    return group;
  }, "new");
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: group.name } });
  fireEvent.click(button("Criar espaço"));
  await screen.findByText(group.name);
  assert.equal(created[0].public, false);
  const input = screen.getByLabelText("Texto");
  fireEvent.change(input, { target: { value: "Boa tarde!" } });
  fireEvent.click(button("Enviar ao grupo"));
  await waitFor(() => assert.equal(input.disabled || input.closest("fieldset").disabled, false));
  assert.equal(input.value, "Boa tarde!");
  fireEvent.click(button("Enviar ao grupo"));
  await waitFor(() => assert.equal(input.value, ""));
  assert.equal(sent.length, 2);
  assert.ok(sent[0].requestKey);
  assert.deepEqual(sent[0], sent[1]);
});

test("group poll accepts a vote then refreshes counts", async () => {
  let choice;
  setup((path, method, body) => {
    if (method === "PUT") {
      assert.equal(path, "/api/spaces/" + id + "/entries/p1/vote");
      choice = body.choice;
      return;
    }
    return { ...group, entries: [
      { id: "p1", kind: "poll", text: "Quando?", author: user, choice, createdAt: "2026-01-01T14:00:00.000Z",
        results: [{ label: "Hoje", count: 0 }, { label: "Amanhã", count: choice === 1 ? 1 : 0 }] },
    ] };
  }, id);
  fireEvent.click(await screen.findByRole("button", { name: "Amanhã 0" }));
  const voted = await screen.findByRole("button", { name: "Amanhã 1" });
  assert.equal(voted.getAttribute("aria-pressed"), "true");
  assert.equal(choice, 1);
});

test("public catalog opens selected service and creator statistics display", async () => {
  setup((path) => {
    if (path === "/api/spaces") return [];
    if (path.endsWith("/catalog")) return { items: [{ id: "s1", kind: "service", text: "Mentoria", spaceId: id, space: "Projeto" }] };
    return { ...group, kind: "store" };
  });
  fireEvent.click(button("Catálogo"));
  fireEvent.click(await screen.findByText("Mentoria"));
  await screen.findByText(group.name);
  assert.equal(screen.getByLabelText("Ver no espaço").value, "service");
  fireEvent.click(button("Meu painel"));
  await screen.findByText("Painel de criadores");
  assert.equal(screen.getByText("Publicações").nextElementSibling.textContent, "2");
});

test("iCalendar protects line breaks and folds UTF-8 text at 75 octets", () => {
  const event = { id, startsAt: "2026-06-02T12:45:00.000Z", createdAt: "2026-01-20T00:00:00.000Z",
    text: "Aula; especial, parte 1\r\nURL:teste " + "árvore ".repeat(50) };
  const data = decodeURIComponent(calendarFile(event).split(",").slice(1).join(","));
  assert.ok(data.includes("DTSTART:20260602T124500Z"));
  assert.ok(data.includes("Aula\\; especial\\, parte 1\\nURL:teste"));
  assert.ok(data.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75));
});

test("canal exibe preço simulado, confirma o criador e permite cancelar",async()=>{
  const changes=[];
  setup((path,method,body)=>{
    if (path.endsWith("/subscription")) {
      changes.push({method,body});
      return;
    }
    const active=changes.at(-1)?.method==="PUT";
    return {...group,owner:{...user,id:"creator"},kind:"channel",creator:true,mine:false,subscriptionCents:2590,
      subscribedUntil:active?"2030-01-01T00:00:00Z":undefined,subscribedCents:active?2590:undefined};
  },id);
  await screen.findByText(/Valor simulado por 30 dias.*25,90/);
  fireEvent.click(button(/Assinar por 30 dias/));
  fireEvent.click(await screen.findByRole("button",{name:/Cancelar assinatura de teste/}));
  await screen.findByRole("button",{name:/Assinar por 30 dias/});
  assert.deepEqual(changes,[{method:"PUT",body:{cents:2590,creatorId:"creator"}},{method:"DELETE",body:{expiresAt:"2030-01-01T00:00:00Z",cents:2590}}]);
});

test("criador pode definir o preço de teste em centavos",async()=>{
  let cents=0;
  setup((path,method,body)=>{
    if (path.endsWith("/subscription/price") && method==="PUT") {
      cents=body.cents;
      return;
    }
    return {...group,kind:"channel",creator:true,subscriptionCents:cents};
  },id);
  fireEvent.click(await screen.findByText(/Preço de teste por 30 dias/));
  fireEvent.change(screen.getByLabelText("Valor simulado em reais"),{target:{value:"12.99"}});
  fireEvent.click(button("Salvar preço de teste"));
  await screen.findByText(/Preço de teste por 30 dias.*12,99/);
  assert.equal(cents,1299);
});

test("checkout de canal exige revisão antes do envio e não libera conteúdo por redirecionamento", async()=>{
  const order={id:"test-pass",cents:2590,deadline:Date.now()+3600000};
  const changes=[];
  let pending,active=false;
  const link="https://checkout.stripe.com/c/pay/cs_test_local";
  setup((path,method,body)=>{
    if(method==="PUT") {
      changes.push(body);
      pending=order;
      return;
    }
    if(path.endsWith("/checkout/test-pass/verify")) {
      if(!pending.started){
        pending={...pending,started:true};
        return {id:order.id,url:link};
      }
      pending=null;
      active=true;
      return;
    }
    return {...group,owner:{...user,id:"creator"},kind:"channel",creator:true,mine:false,subscriptionCents:2590,
      subscribedUntil:active?"2030-01-01T00:00:00Z":undefined,subscribedCents:active?2590:undefined,
      channelCheckout:{order:pending}};
  },id);
  fireEvent.click(await screen.findByRole("button",{name:/Revisar assinatura/}));
  assert.deepEqual(changes,[{creatorId:"creator",cents:2590}]);
  const create=await screen.findByRole("button",{name:"Gerar link no Stripe de teste"});
  assert.equal(screen.queryByRole("link",{name:/Abrir Stripe/}),null);
  fireEvent.click(create);
  assert.equal((await screen.findByRole("link",{name:/Abrir Stripe/})).href,link);
  assert.equal(screen.queryByRole("button",{name:/Cancelar assinatura de teste/}),null);
  fireEvent.click(await screen.findByRole("button",{name:"Verificar pagamento de teste"}));
  await screen.findByRole("button",{name:/Cancelar assinatura de teste/});
});

test("assinaturas mostram o preço aceito e o total por canal sem traduzir os nomes", () => {
  const passes = {
    subscriptions: [{id,name:"Assinaturas ativas",owner:"ana",cents:1950,expiresAt:"2027-01-01T02:00:00Z"}],
    channels: [{id:"mine",name:"Total simulado",active:2,cents:4200}],
  };
  const opened = [];
  const panel = (sandbox,busy) => <LocaleProvider><LanguagePicker/><CreatorPanel user={user} busy={busy}
    open={channel => opened.push(channel)} account={{...account,creator:true,sandbox,passes}} /></LocaleProvider>;
  const {rerender} = render(panel(true,false));
  assert.match(button(/@ana/).textContent,/19,50/);
  fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
  const pass=button(/Assinaturas ativas/);
  assert.match(pass.textContent,/19\.50/);
  assert.equal(pass.querySelector("time").dateTime,passes.subscriptions[0].expiresAt);
  fireEvent.click(pass);
  fireEvent.click(button(/Total simulado.*Active subscriptions.*2.*42\.00/));
  assert.deepEqual(opened,[id,"mine"]);
  fireEvent.click(button("Cancel test subscription"));
  assert.ok(button("Keep subscription"));
  assert.ok(button("Confirm cancellation"));
  passes.subscriptions[0]={...passes.subscriptions[0],expiresAt:"2027-02-01T02:00:00Z"};
  rerender(panel(true,true));
  assert.equal(screen.queryByRole("button",{name:"Confirm cancellation"}),null);
  assert.equal(button("Cancel test subscription").disabled,true);
  assert.equal(button(/@ana/).disabled,true);
  rerender(panel(false,false));
  assert.equal(screen.queryByText("My test subscriptions"),null);
  assert.equal(screen.queryByText("Test subscriptions by channel"),null);
});

test("a proteção de localização mantém colaboração e retira a divulgação de vagas e eventos públicos", async () => {
  const young = {...user,identity:{location:{age:"minor"}}};
  vi.stubGlobal("fetch",async(url) => Response.json(url==="/api/spaces/account" ? account :
    {...group,kind:"community",mine:false,public:true}));
  const {container}=render(<Spaces initialSpace={id} user={young} onFlash={()=>{}} />);
  await screen.findByText(group.name);
  await waitFor(()=>{
    const select=container.querySelector('select[name="kind"]');
    assert.ok(select);
    const choices=Array.from(select.options,o=>o.value);
    for (const name of ["task","poll","message"]) assert.ok(choices.includes(name));
    for (const name of ["job","event"]) assert.ok(!choices.includes(name));
  });
  fireEvent.click(button("Criar"));
  assert.ok(screen.getByText(/proteção de localização mantém o espaço privado/));
  assert.equal(container.querySelector('input[name="city"]'),null);
  assert.equal(screen.queryByLabelText(/Público para a comunidade/),null);
});

test("pedidos de canais abrem apenas o canal e distinguem revisão de verificação", () => {
  const pending = [
    {id:"first",name:"Pedidos de teste",owner:"bia",cents:1500,expiresAt:"2027-01-01T03:00:00Z",started:false},
    {id:"next",name:"Oficina",owner:"leo",cents:500,expiresAt:"2027-01-01T04:00:00Z",started:true},
  ];
  const passes = {pending,subscriptions:[],channels:[]};
  const opened = [];
  const panel = (sandbox,busy) => <LocaleProvider><LanguagePicker/><CreatorPanel user={user} busy={busy}
    open={channel=>opened.push(channel)} account={{...account,sandbox,passes}} /></LocaleProvider>;
  const {rerender}=render(panel(true,false));
  fireEvent.change(screen.getByLabelText(/Idioma|Language/),{target:{value:"en"}});
  const first=button(/Pedidos de teste.*@bia.*15\.00.*Review test order/);
  assert.equal(first.querySelector("time").dateTime,pending[0].expiresAt);
  fireEvent.click(first);
  fireEvent.click(button(/@leo.*Verify test payment/));
  assert.deepEqual(opened,["first","next"]);
  assert.equal(screen.queryByRole("link",{name:/Stripe/}),null);
  rerender(panel(true,true));
  assert.equal(button(/@bia/).disabled,true);
  rerender(panel(false,false));
  assert.equal(screen.queryByText("Pending channel orders"),null);
});

test("painel cancela apenas o passe confirmado, trata recusa e atualiza mesmo com recarga interrompida",async()=>{
  const passes = {subscriptions:[
    {id,name:"Fotografia",owner:"bia",cents:1290,expiresAt:"2027-01-01T02:00:00Z"},
    {id:"outro",name:"Desenho",owner:"leo",cents:0,expiresAt:"2027-02-01T02:00:00Z"},
  ],channels:[]};
  const flash=vi.fn(), calls=[];
  let refresh=0, finish;
  localStorage.setItem("datatree_token","sessao-local");
  vi.stubGlobal("fetch",async(url,options)=>{
    if(url==="/api/spaces/account?passes=1") {
      refresh++;
      if(refresh===2) throw Error("offline");
      return Response.json({...account,passes});
    }
    calls.push([url,options.method,options.headers.get("Authorization"),JSON.parse(options.body)]);
    if(calls.length===1) return Response.json({error:"Acesso negado."},{status:403});
    return new Promise(resolve=>{finish=resolve;});
  });
  render(<Spaces user={user} initialSpace="account" onFlash={flash}/>);
  const cancel=()=>screen.getAllByRole("button",{name:"Cancelar assinatura de teste"});
  await screen.findByRole("button",{name:/Fotografia/});
  fireEvent.click(cancel()[0]);
  assert.match(button("Confirmar cancelamento").getAttribute("aria-describedby"),new RegExp(id));
  fireEvent.click(button("Manter assinatura"));
  assert.equal(screen.queryByRole("button",{name:"Confirmar cancelamento"}),null);
  assert.deepEqual(calls,[]);
  fireEvent.click(cancel()[0]);
  fireEvent.click(button("Confirmar cancelamento"));
  await waitFor(()=>assert.equal(flash.mock.calls.at(-1)?.[0],"Acesso negado."));
  assert.ok(button(/Fotografia/));
  fireEvent.click(button("Confirmar cancelamento"));
  assert.equal(button("Confirmar cancelamento").disabled,true);
  passes.subscriptions.shift();
  finish(new Response(null,{status:204}));
  await screen.findByRole("alert");
  assert.equal(flash.mock.calls.at(-1)[0],"Assinatura de teste cancelada.");
  assert.equal(screen.queryByRole("button",{name:/Fotografia/}),null);
  assert.ok(button(/Desenho/));
  fireEvent.click(button("Tentar novamente"));
  await waitFor(()=>assert.equal(refresh,3));
  assert.equal(cancel().length,1);
  assert.deepEqual(calls,Array(2).fill(["/api/spaces/"+id+"/subscription","DELETE","Bearer sessao-local",{expiresAt:"2027-01-01T02:00:00Z",cents:1290}]));
});
