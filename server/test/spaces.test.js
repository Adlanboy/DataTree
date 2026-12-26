import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { migrateSpaces } from "../src/space-schema.js";
import { storageLimit } from "../src/plans.js";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "dt-spaces-"));
Object.assign(process.env, {
  DATA_DIR: path.join(folder, "db"), UPLOAD_DIR: path.join(folder, "files"), SEED_DEMO: "false",
  NODE_ENV: "test", DATATREE_COMMERCE_SANDBOX: "1",
});
let origin, server, db, owner, peer, other;

async function call(user, route, method = "GET", body, expected = method === "GET" ? 200 : 204) {
  const response = await fetch(origin + "/api" + route, {
    method, headers: {
      ...(user ? { Authorization: "Bearer " + user.token } : {}),
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const data = response.headers.get("content-type")?.includes("application/json")
    ? await response.json() : await response.text();
  assert.equal(response.status, expected, method + " " + route + " " + (data?.error || response.status));
  return data;
}
async function account(username) {
  return call(null, "/auth/register", "POST", {
    username, name: username, email: username + "@example.org", password: "PassWord_2026_example",
  }, 201);
}
async function create(kind, options = {}) {
  const group = await call(owner, "/spaces", "POST", { kind, name: kind, ...options }, 201);
  return "/spaces/" + group.id;
}
const add = (group, kind, options = {}, who = owner, status = 201) =>
  call(who, group + "/entries", "POST", { text: "teste " + kind, kind, ...options }, status);
async function file() {
  const data = new FormData();
  data.append("file", new Blob(["Conteúdo pessoal"], { type: "text/plain" }), "Teste.txt");
  data.append("visibility", "private");
  return call(owner, "/files/upload", "POST", data, 201);
}
before(async () => {
  const application = await import("../src/server.js");
  db = application.db;
  server = application.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
  owner = await account("organizador");
  peer = await account("integrante");
  other = await account("visitante");
});
after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  db?.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

test("private groups require consent, one poll ballot, assignments, retries and linked project invites", async () => {
  const group = await create("group");
  await call(null, group, "GET", undefined, 401);
  await call(other, group, "GET", undefined, 404);
  await call(peer, group + "/membership", "PUT", {}, 404);
  await call(owner, group + "/invite", "POST", { username: peer.user.username });
  assert.equal((await call(peer, "/notifications"))[0].target.kind, "space");
  const poll = await add(group, "poll", { options: ["A", "B"] });
  await add(group, "poll", { options: ["A", "a"] }, owner, 400);
  const ballot = group + "/entries/" + poll.id + "/vote";
  assert.deepEqual((await call(peer, group)).entries, []);
  await call(peer, ballot, "PUT", { choice: 1 }, 403);
  await call(peer, group + "/membership", "PUT");
  await call(peer, ballot, "PUT", { choice: 10 }, 400);
  await Promise.all([0, 1, 0].map((choice) => call(peer, ballot, "PUT", { choice })));
  assert.equal((await call(owner, group)).entries[0].results.reduce((n, opt) => n + opt.count, 0), 1);
  const linked = await add(group, "message", { requestKey: "receipt-a" }, peer);
  const retry = await add(group, "message", { requestKey: "receipt-a" }, peer, 200);
  assert.equal(retry.id, linked.id);
  await add(group, "message", { text: "divergente", requestKey: "receipt-a" }, peer, 409);
  const task = await add(group, "task", { originId: linked.id, assignee: peer.user.id });
  await call(peer, group + "/entries/" + task.id + "/task", "PUT", { done: true });
  const completed = (await call(peer, group + "?kind=task")).entries[0];
  assert.equal(completed.done, true);
  assert.equal(completed.origin.id, linked.id);
  assert.equal(completed.origin.text, "teste message");
  assert.equal(completed.text, "teste task");
  assert.equal(Object.hasOwn(completed,"content_sealed"),false);
  for (const {id} of [poll,linked,task]) {
    const stored = db.prepare("SELECT body,options,content_sealed FROM space_entries WHERE id=?").get(id);
    assert.equal(stored.body,"");
    assert.equal(stored.options,null);
    assert.ok(stored.content_sealed && !stored.content_sealed.includes("teste "));
  }
  const project = await create("project", { parent: group.split("/").at(-1) });
  assert.equal((await call(peer, project)).invited, true);
  await add(project, "task", { originId: linked.id }, owner, 404);
  await call(owner, group + "/people/" + peer.user.id, "DELETE");
  await call(peer, group, "GET", undefined, 404);
});

test("public events and jobs, local discovery and opt-in API omit private activity and withdrawn profiles", async () => {
  const group = await create("community", { public: true, city: "São Paulo", directory: true });
  await add(group, "event", { startsAt: "bad", sharePublicly: true }, owner, 400);
  const event = await add(group, "event", { startsAt: "2100-02-01T00:00:00.000Z", sharePublicly: true });
  assert.equal((await call(other, group + "/entries/" + event.id)).kind, "event");
  await add(group, "job", { sharePublicly: true });
  await add(group, "message");
  const listed = await call(null, "/v1/spaces");
  assert.equal(listed.items.length, 1);
  assert.deepEqual(Object.keys(listed.items[0]).sort(), ["description", "id", "kind", "name"]);
  assert.equal((await call(other, group)).entries.length, 2);
  const secret = (await call(owner, group + "?kind=message")).entries[0];
  await call(other, group + "/entries/" + secret.id, "GET", undefined, 404);
  assert.equal((await call(other, "/spaces/local?city=sao")).length, 3);
  await call(owner, group, "PATCH", { name: "community", public: false });
  assert.equal((await call(null, "/v1/spaces")).items.length, 0);
  await call(other, group, "GET", undefined, 404);
  assert.equal((await call(other, "/spaces/local?city=sao")).length, 0);
});

test("shared posts, library visibility and account blocks evaluated on every read", async () => {
  const group = await create("team", { public: true });
  await call(peer, group + "/membership", "PUT");
  const media = await file();
  const post = await call(owner, "/posts", "POST", { content: "publicação" }, 201);
  await add(group, "message", { fileId: media.id, postId: post.id });
  const shared = (await call(peer, group)).entries[0];
  assert.equal(shared.file, undefined);
  assert.equal(shared.post.id, post.id);
  await call(owner, "/posts/" + post.id, "DELETE", undefined, 204);
  assert.equal((await call(peer, group)).entries[0].post, undefined);
  await call(peer, "/messages/blocks/" + owner.user.id, "PUT", undefined, 200);
  await call(peer, group, "GET", undefined, 404);
  await call(peer, "/messages/blocks/" + owner.user.id, "DELETE", undefined, 200);
  await call(owner, group + "/github", "PUT", { repository: "https://invalid.example/path" }, 400);
  await call(peer, group + "/github", "PUT", { repository: "foo/bar" }, 403);
  await call(owner, group + "/github", "PUT", { repository: "Adlanboy/DataTree" });
  assert.equal((await call(peer, group)).repository, "Adlanboy/DataTree");
});

test("sandbox quotas, referrals, subscriptions and creator channel gates", async () => {
  const panel = "/spaces/account";
  const me = peer.user.id;
  await call(peer, panel + "/plan", "PUT", { plan: "plus", extraGiB: 5 }, 200);
  assert.equal(storageLimit(db, me), 15 * 1024 ** 3);
  await call(peer, panel + "/plan", "PUT", { plan: "business", extraGiB: 20 }, 200);
  assert.equal(storageLimit(db, me), 70 * 1024 ** 3);
  await call(peer, panel + "/referral", "PUT", { username: owner.user.username });
  await call(peer, panel + "/referral", "PUT", { username: owner.user.username }, 409);
  assert.equal((await call(owner, panel)).stats.referrals, 1);
  await call(owner, panel + "/creator", "PUT");
  const group = await create("channel", { public: true });
  await call(peer, group + "/membership", "PUT");
  await add(group, "message", {}, peer, 403);
  await add(group, "premium");
  assert.equal((await call(peer, group)).entries.length, 0);
  await call(peer, group + "/subscription", "PUT");
  assert.equal((await call(peer, group)).entries.length, 1);
  process.env.NODE_ENV = "production";
  try {
    await call(peer, panel + "/plan", "PUT", { plan: "business", extraGiB: 20 }, 404);
    assert.equal(storageLimit(db, me), 1024 ** 3);
    assert.equal((await call(peer, group)).entries.length, 0);
  } finally { process.env.NODE_ENV = "test"; }
  await call(peer, group + "/subscription", "DELETE");
  assert.equal((await call(peer, group)).entries.length, 0);
});

test("store sandbox licenses require active entitlement, service reviews require orders", async () => {
  const group = await create("store", { public: true });
  await call(peer, group + "/membership", "PUT");
  const media = await file();
  const product = { sharePublicly: true, cents: 500, fileId: media.id };
  await add(group, "product", product, owner, 400);
  const item = await add(group, "product", { ...product, license: true });
  const where = group + "/entries/" + item.id;
  await call(peer, where + "/download", "GET", undefined, 404);
  await call(peer, where + "/order", "PUT");
  assert.equal(await call(peer, where + "/download"), "Conteúdo pessoal");
  await call(other, where + "/download", "GET", undefined, 403);
  process.env.NODE_ENV = "production";
  try { await call(peer, where + "/download", "GET", undefined, 404); }
  finally { process.env.NODE_ENV = "test"; }
  db.prepare("UPDATE files SET visibility='public' WHERE id=?").run(media.id);
  await call(peer, where + "/download", "GET", undefined, 404);
  const service = await add(group, "service", { sharePublicly: true, cents: 3500 });
  const target = group + "/entries/" + service.id;
  await call(peer, target + "/rating", "PUT", { rating: 4 }, 403);
  await call(peer, target + "/order", "PUT");
  await call(peer, target + "/rating", "PUT", { rating: 4 });
  migrateSpaces(db);
  assert.equal((await call(owner, group + "?kind=service")).entries[0].reviews.average, 4);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("catalog search and member ratings stay isolated from test purchases and private invitations", async () => {
  const group = await create("store", { public: true, city: "Florianópolis" });
  const service = await add(group, "service", { text: "Consultoria", sharePublicly: true, cents: 4200 });
  const item = group + "/entries/" + service.id;
  await call(peer, group + "/membership", "PUT");
  process.env.NODE_ENV = "production";
  try {
    await call(other, item + "/rating", "PUT", { rating: 5 }, 403);
    await call(owner, item + "/rating", "PUT", { rating: 5 }, 403);
    await call(peer, item + "/rating", "PUT", { rating: 5 });
    await call(peer, item + "/rating", "PUT", { rating: 3 });
    const report = (await call(other, group)).entries[0].reviews;
    assert.deepEqual(report, { average: 3, count: 1 });
    const catalog = (await call(peer, "/spaces/catalog?kind=service&q=consultoria")).items;
    assert.equal(catalog.length, 1);
    assert.equal(catalog[0].id, service.id);
  } finally { process.env.NODE_ENV = "test"; }
  assert.equal((await call(owner, group)).entries[0].reviews.count, 0);
  await call(owner, group, "PATCH", { name: "Privado" });
  await call(owner, group + "/invite", "POST", { username: other.user.username });
  assert.equal((await call(other, group)).entries.length, 0);
  assert.equal((await call(peer, "/spaces/catalog?kind=service&q=consultoria")).items.length, 0);
});

test("GitHub extension allows only the selected public repository and rechecks membership after lookup", async () => {
  const group = await create("project", { public: true });
  await call(peer, group + "/membership", "PUT");
  await call(owner, group + "/github", "PUT", { repository: "Adlanboy/.." }, 400);
  await call(owner, group + "/github", "PUT", { repository: "Adlanboy/DataTree" });
  const original = globalThis.fetch;
  let revoked = false, malformed = false;
  globalThis.fetch = (url, options) => {
    if (String(url).startsWith(origin)) return original(url, options);
    assert.equal(url, "https://api.github.com/repos/Adlanboy/DataTree");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, undefined);
    if (revoked) db.prepare("UPDATE space_people SET state='removed' WHERE space_id=? AND user_id=?")
      .run(group.split("/").at(-1), peer.user.id);
    return Promise.resolve(Response.json({
      private: false, full_name: "Adlanboy/DataTree", default_branch: "main", open_issues_count: malformed ? -1 : 0,
    }));
  };
  try {
    assert.equal((await call(peer, group + "/github")).name, "Adlanboy/DataTree");
    malformed = true;
    await call(peer, group + "/github", "GET", undefined, 503);
    malformed = false;
    revoked = true;
    await call(peer, group + "/github", "GET", undefined, 403);
  } finally { globalThis.fetch = original; }
});

test("ownership transfer is bilateral, fresh, expiring and permits former owner erasure", async () => {
  const founder = await account("fundadora");
  const password = "PassWord_2026_example";
  const group = await call(founder, "/spaces", "POST", { kind: "community", name: "Coletivo", public: true, directory: true }, 201);
  const target = "/spaces/" + group.id;
  const proof = { password, recipient: peer.user.id };
  const erase = { password, confirmation: "EXCLUIR @" + founder.user.username };
  await call(founder, "/me/security/account", "DELETE", erase, 409);
  await call(founder, target + "/transfer", "POST", proof, 409);
  await call(peer, target + "/membership", "PUT");
  await call(other, target + "/membership", "PUT");
  await call(founder, target + "/transfer", "POST", { recipient: peer.user.id }, 403);
  const propose = async () => target + "/transfer/" + (await call(founder, target + "/transfer", "POST", proof, 201)).id;
  const accept = { password, accept: true };
  const first = await propose();
  assert.equal((await call(other, target)).transfer, null);
  await call(other, first, "PUT", accept, 409);
  await call(peer, first, "DELETE");
  await call(peer, first, "PUT", accept, 409);
  const stale = await propose();
  db.prepare("UPDATE space_transfers SET expires_at='2001-01-01' WHERE space_id=?").run(group.id);
  await call(peer, stale, "PUT", accept, 409);
  const abandoned = await propose();
  await call(peer, target + "/membership", "DELETE");
  await call(peer, target + "/membership", "PUT");
  await call(peer, abandoned, "PUT", accept, 409);
  const active = await propose();
  await call(peer, active, "PUT", accept);
  await call(peer, active, "PUT", accept, 409);
  await call(founder, target, "PATCH", { name: "Tentativa" }, 403);
  assert.equal((await call(peer, target)).directory, false);
  await call(founder, "/me/security/account", "DELETE", erase);
  assert.equal((await call(other, target)).owner.id, peer.user.id);
  assert.equal(db.prepare("SELECT count(*) n FROM space_ownership_log WHERE space_id=?").get(group.id).n, 1);
});

test("live membership controls, session isolation, temporary chat and revocation", async () => {
  const group = await create("community", { public: true });
  const root = group + "/broadcast";
  await call(peer, group + "/membership", "PUT");
  await call(peer, root, "POST", { consent: true }, 403);
  await call(owner, root, "POST", {}, 400);
  const host = await call(owner, root, "POST", { consent: true }, 201);
  const path = root + "/" + host.id;
  await call(other, path + "/join", "POST", { consent: true }, 403);
  const viewer = await call(peer, path + "/join", "POST", { consent: true }, 201);
  const sync = path + "/sync";
  await call(peer, sync, "POST", { lease: host.lease }, 404);
  await call(peer, sync, "POST", { lease: viewer.lease, offer: "invalid" }, 400);
  await call(peer, sync, "POST", { lease: viewer.lease, chat: "Olá!" }, 200);
  const current = await call(owner, sync, "POST", { lease: host.lease }, 200);
  assert.equal(current.chat[0].text, "Olá!");
  assert.equal(current.viewers, 1);
  assert.ok(!JSON.stringify(current).includes(viewer.lease));
  await call(owner, group + "/people/" + peer.user.id, "DELETE");
  await call(peer, sync, "POST", { lease: viewer.lease }, 404);
  const pruned = await call(owner, sync, "POST", { lease: host.lease }, 200);
  assert.equal(pruned.viewers, 0);
  assert.equal(pruned.chat.length, 0);
  await call(owner, sync, "POST", { lease: host.lease, leave: true });
  await call(owner, sync, "POST", { lease: host.lease }, 404);
  assert.equal((await call(owner, group)).broadcast, undefined);
});

test("preço de teste exige aceite, preserva vigência e revoga acesso ao sair ou bloquear",async()=>{
  // Isolate the subscriber from the write budget of earlier spaces.
  const peer=await account("assinantedocanal");
  const channel=await create("channel",{public:true});
  const sub=channel+"/subscription", price=sub+"/price", panel="/spaces/account";
  const offer={cents:2590,creatorId:owner.user.id};
  const stats=async()=> (await call(owner,panel)).stats.testSubscriptionCents;
  await call(owner,panel+"/creator","PUT");
  await call(peer,channel+"/membership","PUT");
  await call(owner,price,"PUT",{cents:-1},400);
  await call(owner,price,"PUT",offer);
  await call(peer,price,"PUT",{cents:0},403);
  await call(owner,sub,"PUT",offer,403);
  await call(other,sub,"PUT",offer,403);
  assert.equal((await call(other,channel)).subscriptionCents,undefined);
  await add(channel,"premium",{text:"Aula para assinantes"});
  for(const body of [undefined,{...offer,cents:1},{...offer,creatorId:peer.user.id}])
    await call(peer,sub,"PUT",body,409);
  await call(peer,sub,"PUT",offer);
  const first=await call(peer,channel);
  assert.equal(first.entries.length,1);
  assert.equal(first.subscribedCents,2590);
  for (const snapshot of [{expiresAt:first.subscribedUntil,cents:500},{expiresAt:"2020-01-01",cents:2590}])
    await call(peer,sub,"DELETE",snapshot,409);
  assert.equal((await call(peer,channel)).subscribedUntil,first.subscribedUntil);
  const passes=async person=>(await call(person,panel+"?passes=1")).passes;
  assert.equal((await call(peer,panel)).passes,undefined);
  assert.deepEqual(await passes(peer),{subscriptions:[{id:first.id,name:"channel",owner:owner.user.username,
    cents:2590,expiresAt:first.subscribedUntil}],channels:[]});
  assert.deepEqual(await passes(owner),{subscriptions:[],channels:[{id:first.id,name:"channel",active:1,cents:2590}]});
  assert.deepEqual(await passes(other),{subscriptions:[],channels:[]});
  migrateSpaces(db);
  process.env.NODE_ENV = "production";
  try {
    const result=await call(peer,channel);
    assert.equal(result.entries.length,0);
    assert.equal(result.subscriptionCents,undefined);
    assert.equal(result.subscribedCents,undefined);
    assert.equal(await passes(peer),undefined);
    await call(owner,price,"PUT",offer,404);
    await call(peer,sub,"PUT",offer,404);
  } finally { process.env.NODE_ENV = "test"; }
  await call(owner,price,"PUT",{cents:500});
  const newOffer={...offer,cents:500};
  await call(peer,sub,"PUT",newOffer);
  assert.equal((await call(peer,channel)).subscribedUntil,first.subscribedUntil);
  assert.equal(await stats(),2590);
  assert.equal((await passes(peer)).subscriptions[0].cents,2590);
  db.prepare("UPDATE space_test_subscriptions SET expires_at='2020-01-01' WHERE space_id=?").run(first.id);
  assert.equal((await call(peer,channel)).entries.length,0);
  assert.deepEqual((await passes(peer)).subscriptions,[]);
  assert.deepEqual((await passes(owner)).channels,[]);
  await call(peer,sub,"PUT",newOffer);
  assert.equal(await stats(),500);
  await call(peer,channel+"/membership","DELETE");
  await call(peer,channel+"/membership","PUT");
  assert.equal((await call(peer,channel)).entries.length,0);
  await call(peer,sub,"PUT",newOffer);
  await call(owner,"/messages/blocks/"+peer.user.id,"PUT",undefined,200);
  await call(owner,"/messages/blocks/"+peer.user.id,"DELETE",undefined,200);
  assert.equal(await stats(),0);
  assert.deepEqual((await passes(peer)).subscriptions,[]);
  await call(peer,sub,"PUT",newOffer);
  await call(owner,channel+"/people/"+peer.user.id,"DELETE");
  assert.equal(await stats(),0);
  await call(owner,panel+"/creator","DELETE");
  await call(owner,panel+"/creator","PUT");
  assert.equal((await call(owner,channel)).subscriptionCents,0);
});

test("agenda compartilhada pagina por início e ID sem perder empates, revoga acesso entre páginas",async()=>{
  const space=await create("community",{public:true});
  const insert=db.prepare("INSERT INTO space_entries(id,space_id,author_id,kind,body,starts_at,created_at) VALUES (?,?,?,'event',?,?,?)");
  const ids=[];
  for(let i=0;i<65;i++){
    const id="agenda-"+String(i).padStart(2,"0");
    ids.push(id);
    const date="2099-05-"+(i<59?"01":"02")+"T09:00:00.000Z";
    insert.run(id,space.split("/").pop(),owner.user.id,id,date,"2026-02-10T10:00:00.000Z");
  }
  const url=space+"?kind=event";
  const first=await call(other,url);
  assert.equal(first.next,ids[59]);
  const next=url+"&before="+first.next;
  const last=await call(other,next);
  assert.equal(last.next,null);
  assert.deepEqual([...first.entries,...last.entries].map(row=>row.id),ids);
  const otherKind=await add(space,"job",{sharePublicly:true});
  await call(other,url+"&before="+otherKind.id,"GET",undefined,404);
  await call(owner,space,"PATCH",{name:"agenda",public:false});
  await call(other,next,"GET",undefined,404);
});

test("proteção de localização cobre espaços, agenda pública, links e membros já inscritos",async()=>{
  const person=await account("leitorprotegido");
  const group=await create("community",{public:true,city:"Campinas"});
  await call(person,group+"/membership","PUT");
  const data={startsAt:"2100-04-01T12:00:00.000Z",sharePublicly:true,text:"Visita à exposição"};
  const event=await add(group,"event",data,person);
  await add(group,"job",{text:"Guia da visita",sharePublicly:true},person);
  assert.equal((await call(owner,group)).entries.length,2);
  await call(person,"/me/profile","PATCH",{identity:{location:{age:"minor"}}},200);
  const hidden=await call(owner,group);
  assert.equal(hidden.entries.length,0);
  assert.deepEqual((await call(owner,group+"?kind=event")).entries,[]);
  await call(owner,group+"?kind=event&before="+event.id,"GET",undefined,404);
  await call(other,group+"/entries/"+event.id,"GET",undefined,404);
  assert.equal((await call(person,group)).entries.length,2);
  assert.equal((await call(person,group)).city,"");
  assert.equal((await call(other,"/spaces/catalog?q=exposi")).items.length,0);
  await add(group,"event",data,person,403);
  await add(group,"job",{sharePublicly:true},person,403);
  await add(group,"message",{text:"Leitura do grupo"},person);
  assert.equal((await call(owner,group)).entries[0].text,"Leitura do grupo");
  const props={kind:"group",name:"Leitura"};
  await call(person,"/spaces","POST",{...props,city:"Campinas"},400);
  const own=await call(person,"/spaces","POST",props,201);
  await call(person,"/spaces/"+own.id,"PATCH",{...props,city:"Campinas"},400);
  await add("/spaces/"+own.id,"event",{...data,sharePublicly:false},person);
});

test("convites, tarefas e transferência revalidam o contato sem retirar a participação existente",async()=>{
  const young=await account("participantejovem"), leader=await account("lidergrupo");
  const handle={username:young.user.username};
  const group=async()=>"/spaces/"+(await call(leader,"/spaces","POST",{kind:"group",name:"Leitura"},201)).id;
  const joined=await group(), pending=await group();
  for (const space of [joined,pending]) await call(leader,space+"/invite","POST",handle);
  await call(young,joined+"/membership","PUT");
  const task={assignee:young.user.id}, proof={password:"PassWord_2026_example",recipient:young.user.id};
  await call(young,"/me/profile","PATCH",{identity:{location:{age:"minor"}}},200);
  const invitations=async()=>{
    const res=await fetch(origin+"/api/notifications",{headers:{Authorization:"Bearer "+young.token}});
    const data=await res.json();
    assert.equal(+res.headers.get("x-notifications-unread"), data.filter(n=>!n.read).length);
    return data.filter(n=>n.target?.kind==="space");
  };
  const unavailable=async()=>{
    assert.deepEqual(await invitations(),[]);
    assert.ok(!(await call(young,"/spaces")).some(s=>"/spaces/"+s.id===pending));
    await call(young,pending,"GET",undefined,404);
    await call(young,pending+"/membership","PUT",{},404);
    await call(leader,pending+"/invite","POST",handle,404);
    await add(joined,"task",task,leader,404);
    await call(leader,joined+"/transfer","POST",proof,409);
    assert.equal((await call(young,joined)).member,true);
  };
  await unavailable();
  await call(young,"/users/"+leader.user.id+"/follow","POST",{},200);
  await call(leader,"/me/follow-requests","POST",handle,202);
  const review="/me/follow-requests/"+leader.user.id;
  await call(young,review,"PATCH",{action:"approve"},200);
  assert.equal((await call(young,pending)).invited,true);
  const alerts=await invitations();
  assert.equal(alerts.length,2);
  const assigned=await add(joined,"task",task,leader);
  const proposal=await call(leader,joined+"/transfer","POST",proof,201);
  assert.equal((await call(young,joined)).transfer.id,proposal.id);
  await call(young,review,"PATCH",{action:"revoke"},200);
  await unavailable();
  await call(young,"/notifications/"+alerts[0].id+"/read","PUT",{},404);
  await call(young,"/notifications?before="+alerts[0].id,"GET",undefined,400);
  await call(young,"/notifications/read","POST",{},200);
  assert.equal(db.prepare("SELECT read_at FROM notifications WHERE id=?").get(alerts[0].id).read_at,null);
  const current=await call(young,joined);
  assert.equal(current.transfer,null);
  assert.equal(current.entries[0].assignee,undefined);
  await call(young,joined+"/entries/"+assigned.id+"/task","PUT",{done:true},403);
  await call(young,joined+"/transfer/"+proposal.id,"PUT",{password:proof.password,accept:true},409);
  await add(joined,"task",task,young);
  await call(young,joined+"/membership","DELETE");
});
