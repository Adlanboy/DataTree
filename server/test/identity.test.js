import { installMinorSafeguards } from "../src/security/minors.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { visibleNow } from "../src/nearby.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(),"dt-identity-"));
const { publicKey, privateKey } = generateKeyPairSync("rsa",{ modulusLength:2048 });
Object.assign(process.env, {
  DATA_DIR: path.join(root,"db"), UPLOAD_DIR: path.join(root,"files"), SEED_DEMO: "false",
  DATATREE_USE_LOCAL_ENV: "false", IDENTITY_PROVIDER:"https://verify.example.test/verify",
  IDENTITY_PUBLIC_KEY: publicKey.export({ type:"spki",format:"pem" }),
});
let base, server, db;

function call(url,session,method="GET",body) {
  return fetch(base+url,{
    method, headers: { ...(session && { Authorization: "Bearer "+session.token }),
      ...(body && { "Content-Type":"application/json" }) }, body:body && JSON.stringify(body),
  });
}
async function json(...args) {
  const r = await call(...args);
  const body = await r.json();
  assert.ok(r.ok, `${args[0]} ${r.status} ${body.error}`);
  return body;
}
const register = username => json("/api/auth/register",null,"POST", {
  name:username, username, email:username+"@example.test", password:"local-testing-2026",
});
const patch = (user,body) => json("/api/me/profile",user,"PATCH",body);

before(async () => {
  const module = await import("../src/server.js");
  db = module.db;
  server = module.app.listen(0,"127.0.0.1");
  await once(server,"listening");
  base = "http://127.0.0.1:"+server.address().port;
});
after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  db?.close();
  fs.rmSync(root,{recursive:true,force:true});
});

test("identidade profissional persiste sem permissões, foto animada e capa respeitam os limites",async () => {
  const owner = await register("perfil-qa");
  const viewer = await register("observador-qa");
  const photo = sharp({create:{ width:14,height:28,channels:3,background:"white" }});
  const coverImage = (await photo.clone().jpeg().toBuffer()).toString("base64");
  const avatarImage = (await sharp({create:{ width:10, height:20, pageHeight:10, channels:3, background:"red" }})
    .gif({ delay:[60,60],keepDuplicateFrames:true }).toBuffer()).toString("base64");
  const identity = { kind:"creator", theme:"paper", status:"On", education:"Curso", portfolio:"Trabalho",
    skills:"UX", experience:"3 anos", interests:"Arte", verified:true, account_role:"dev" };
  const saved = await patch(owner,{ identity,coverImage,avatarImage });
  assert.equal(saved.identity.verified,false);
  const row=db.prepare("SELECT resume,sealed FROM profile_identity WHERE user_id=?").get(owner.user.id);
  assert.equal(row.resume,"{}");
  assert.ok(row.sealed.length>0);
  const exported=(await json("/api/me/export",owner)).identity;
  assert.equal(exported.experience,"3 anos");
  assert.equal("sealed" in exported,false);
  assert.equal(saved.title,"usuario");
  assert.equal(saved.identity.account_role,undefined);
  assert.equal((await call(saved.avatarUrl)).headers.get("content-type"),"image/gif");
  assert.equal((await call(saved.identity.cover)).status,401);
  assert.equal((await call(saved.identity.cover,viewer)).status,200);
  const profile = await json("/api/users/perfil-qa",viewer);
  assert.deepEqual(profile.identity.badges,["Trajetória completa"]);
  assert.equal(profile.identity.location,undefined);
  assert.equal(profile.identity.portfolio,"Trabalho");
  assert.equal(profile.identity.status,"On");
  assert.equal(profile.identity.theme,"paper");
  assert.equal((await call("/api/me/profile",owner,"PATCH",{ identity:{ kind:"admin" } })).status,400);
  assert.equal((await call("/api/me/profile",owner,"PATCH",{ coverImage:avatarImage })).status,400);
  assert.equal((await patch(owner,{ identity:{ kind:"organization" }, publicProfile:false })).identity.kind,"organization");
  assert.equal((await call(saved.identity.cover,viewer)).status,404);
  await patch(owner,{ coverImage:null });
  assert.equal((await call(saved.identity.cover,owner)).status,404);
});

test("solicitação privada exige aceite pelo titular e revoga perfil e posts",async () => {
  const owner = await register("privado-qa");
  const viewer = await register("seguidor-qa");
  await patch(owner,{ publicProfile:false });
  const post = await json("/api/posts",owner,"POST",{ content:"Privado" });
  const requests = "/api/me/follow-requests";
  const review = requests+"/"+viewer.user.id;
  for (let n=0;n<2;n++) await json(requests,viewer,"POST",{ username:"@privado-qa" });
  assert.equal((await json(requests,owner)).length,1);
  assert.equal((await call("/api/users/privado-qa",viewer)).status,404);
  assert.equal((await call(review,viewer,"PATCH",{ action:"approve" })).status,404);
  const approvals = await Promise.all([1,2].map(() => call(review,owner,"PATCH",{ action:"approve" })));
  assert.deepEqual(approvals.map(r => r.status).sort(),[200,404]);
  assert.equal((await json("/api/users/privado-qa",viewer)).isFollowing,true);
  assert.equal((await json("/api/posts/"+post.id,viewer)).id,post.id);
  assert.equal((await json(requests,owner))[0].approved,1);
  await json(review,owner,"PATCH",{ action:"revoke" });
  assert.equal((await call("/api/users/privado-qa",viewer)).status,404);
  assert.equal((await call("/api/posts/"+post.id,viewer)).status,404);
});

test("região aproximada exige consentimento, amizades, validade e ausência de bloqueio",async () => {
  const owner = await register("vizinho-qa");
  const viewer = await register("visitante-qa");
  const exact = { latitude:-5.8113, longitude:-35.209 };
  const endpoint = "/api/map/discover";
  const people = async () => (await json(endpoint,viewer,"POST",exact)).people;
  assert.equal((await call(endpoint,null,"POST",exact)).status,401);
  assert.equal((await call(endpoint,viewer,"POST",{ latitude:0, longitude:181 })).status,400);
  const saved = await patch(owner,{ ...exact, showOnMap:true, city:"Natal", identity:{ kind:"business", interests:"Arte, Design" } });
  assert.equal(saved.latitude,-5.8);
  assert.equal(saved.longitude,-35.2);
  assert.equal((await people())[0].region,undefined);
  assert.equal((await call("/api/me/profile",owner,"PATCH",{ identity:{location:{ marker:true }} })).status,400);
  const location = { marker:true, age:"adult", audience:"friends" };
  await patch(owner,{ identity:{ location } });
  await patch(viewer,{ identity:{ interests:"design" } });
  await json("/api/users/"+owner.user.id+"/follow",viewer,"POST");
  assert.deepEqual(await people(),[]);
  await json("/api/users/"+viewer.user.id+"/follow",owner,"POST");
  assert.equal((await json("/api/users/vizinho-qa",viewer)).identity.friends,true);
  const found = (await people())[0];
  assert.deepEqual(found.region,{latitude:-5.8,longitude:-35.2});
  assert.equal(found.common,1);
  assert.equal(found.kind,"business");
  await json("/api/posts",owner,"POST",{ content:"No cais", place:"Natal" });
  const city = await json(endpoint,viewer,"POST",{ city:"Natal" });
  assert.equal(city.people.length,1);
  assert.equal(city.places[0].place,"Natal");
  await patch(owner,{ identity:{ location:{ until:"2025-01-01T00:00:00Z" } } });
  assert.deepEqual(await people(),[]);
  assert.deepEqual((await json("/api/map/nearby",viewer,"POST",exact)).people,[]);
  await patch(owner,{ identity:{ location:{ until:null } } });
  await json("/api/messages/blocks/"+viewer.user.id,owner,"PUT");
  assert.deepEqual(await people(),[]);
  assert.equal((await call("/api/users/vizinho-qa",viewer)).status,404);
  assert.equal((await json("/api/me",viewer)).latitude,null);
});

test("região fica indisponível para menores e consultas repetidas recebem limite",async () => {
  const user = await register("jovem-qa");
  const here = { latitude:12.34,longitude:32.12 };
  const saved = await patch(user,{ ...here,identity:{ location:{ age:"minor" } } });
  assert.equal(saved.latitude,null);
  assert.equal((await call("/api/map/discover",user,"POST",here)).status,403);
  assert.equal((await call("/api/me/profile",user,"PATCH",{identity:{location:{age:"adult"}}})).status,400);
  const other = await register("consulta-qa");
  for (let i=0;i<15;i++) assert.equal((await call("/api/map",other)).status,200);
  assert.equal((await call("/api/map",other)).status,429);
  assert.equal(visibleNow({from:"19:00",to:"06:00"},"2026-01-01T05:59:00Z"),true);
  assert.equal(visibleNow({from:"19:00",to:"06:00"},"2026-01-01T06:00:00Z"),false);
  assert.equal(visibleNow({from:"08:00",to:"18:00"},"2026-01-01T08:00:00Z"),true);
});

test("cartão digital mantém os cliques por endereço, oculta contagens e rejeita ícones inválidos",async () => {
  const owner = await register("links-qa");
  const url = "https://example.org/";
  const link = { label:"Loja",url,icon:"shop" };
  const card = { title:"Meu perfil", description:"", theme:"claro", links:[link,{label:"Site",url:url+"site"}], published:true };
  const path = "/api/public/cards/links-qa";
  const me = "/api/me/card";
  await json(me,owner,"PUT",card);
  assert.equal((await call(path+"/click",null,"POST",{index:1,url})).status,404);
  assert.equal((await call(path+"/click",null,"POST",{index:0,url})).status,204);
  const changed = await json(me,owner,"PUT",{ ...card, links:[...card.links].reverse() });
  assert.deepEqual(changed.clicks,[0,1]);
  const visible = await json(path);
  assert.equal(visible.clicks,undefined);
  assert.equal(visible.links[1].icon,"shop");
  assert.equal((await call(me,owner,"PUT",{...card,links:[{...link,icon:"<svg>"}]})).status,400);
  await json(me+"/unpublish",owner,"POST");
  assert.equal((await call(path+"/click",null,"POST",{index:1,url})).status,404);
});

test("verificação exige consentimento, identidade assinada e nonce de uso único, e expira na troca do nome",async () => {
  const user = await register("prova-qa");
  const path = "/api/me/identity-proof";
  assert.equal((await call(path,user,"POST",{})).status,400);
  const {url} = await json(path,user,"POST",{consent:true});
  const nonce = new URL(url).searchParams.get("nonce");
  const sign = name => jwt.sign({ nonce,name,identity_verified:true },privateKey,{
    algorithm:"RS256", audience:"datatree-profile",issuer:"https://verify.example.test", expiresIn:300,
  });
  assert.equal((await call(path,user,"PUT",{proof:sign("Outro")})).status,400);
  const proof = sign(user.user.name);
  assert.equal((await json(path,user,"PUT",{proof})).verified,true);
  assert.equal((await call(path,user,"PUT",{proof})).status,400);
  assert.equal((await json("/api/me",user)).identity.verified,true);
  assert.equal((await patch(user,{name:"Novo"})).identity.verified,false);
});

test("proteção para menores revoga consentimentos e exige vínculo mútuo nos dois sentidos",async()=>{
  const young=await register("menor-teste"), other=await register("contato-teste");
  const me=young.user.id, contact=other.user.id, privacy="/api/me/message-privacy";
  const declare={identity:{location:{age:"minor"}}};
  const follow=(a,b)=>json("/api/users/"+b.user.id+"/follow",a,"POST");
  const send=(a,b)=>call("/api/messages",a,"POST",{to:b.user.id,text:"Oi!"});
  await json(privacy,young,"PATCH",{policy:"requests",receipts:true,activity:true});
  await json("/api/messages/requests/"+me,other,"PUT");
  db.prepare("INSERT INTO ai_consent VALUES (?,?,?,?)").run(contact,me,"local",Date.now()+60000);
  await patch(young,declare);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ai_consent WHERE contact_id=?").get(me).n,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM chat_requests WHERE receiver_id=?").get(me).n,0);
  assert.deepEqual(await json(privacy,young),{policy:"following",blocked:[],receipts:false,activity:false,restrictedContacts:true});
  for (const change of [{policy:"requests"},{policy:"everyone"},{receipts:true},{activity:true}])
    assert.equal((await call(privacy,young,"PATCH",{policy:"following",...change})).status,400);
  assert.deepEqual(await json("/api/messages/permissions/"+me,other),{canSend:false,blockedByMe:false});
  assert.ok((await send(young,young)).ok);
  await follow(young,other);
  for (const [from,to] of [[other,young],[young,other]]) assert.equal((await send(from,to)).status,403);
  assert.equal((await call("/api/users/"+me+"/follow",other,"POST")).status,404);
  await json("/api/me/follow-requests",other,"POST",{username:young.user.username});
  await json("/api/me/follow-requests/"+contact,young,"PATCH",{action:"approve"});
  assert.ok((await send(other,young)).ok);
  await follow(other,young);
  assert.equal((await send(young,other)).status,403);
  await json(privacy,other,"PATCH",{policy:"none"});
  await patch(other,declare);
  assert.equal((await json(privacy,other)).policy,"none");
});

test("proteção torna perfil e cartão privados e exige nova aprovação de seguidores públicos",async()=>{
  const owner=await register("protegido-qa"), viewer=await register("anterior-qa");
  const profile="/api/users/"+owner.user.username, card="/api/public/cards/"+owner.user.username;
  const requests="/api/me/follow-requests", review=requests+"/"+viewer.user.id;
  const send=(a,b)=>call("/api/messages",a,"POST",{to:b.user.id,text:"Oi!"});
  const draft={title:"Portfólio",description:"",theme:"claro",published:true,
    links:[{label:"Página",url:"https://example.org/",icon:"link"}]};
  await json("/api/me/card",owner,"PUT",draft);
  assert.equal((await call(card,null)).status,200);
  for (const [a,b] of [[owner,viewer],[viewer,owner]]) await json("/api/users/"+b.user.id+"/follow",a,"POST");
  await patch(owner,{city:"Cidade anterior"});
  const old=await json("/api/posts",owner,"POST",{content:"Arquivo antigo",place:"Cidade antiga"});
  const places=async()=> (await json("/api/map/discover",viewer,"POST",{city:"Cidade antiga"})).places;
  assert.ok((await places()).some(row=>row.id===old.id));
  const saved=await patch(owner,{publicProfile:true,identity:{location:{age:"minor"}}});
  assert.equal(saved.publicProfile,false);
  assert.equal((await call(card,null)).status,404);
  assert.equal((await json("/api/me/card",owner)).title,draft.title);
  assert.equal((await call(profile,viewer)).status,404);
  assert.equal((await call("/api/me/profile",owner,"PATCH",{publicProfile:true})).status,400);
  assert.equal((await call("/api/me/card",owner,"PUT",draft)).status,409);
  for (const [a,b] of [[owner,viewer],[viewer,owner]]) assert.equal((await send(a,b)).status,403);
  await json(requests,viewer,"POST",{username:owner.user.username});
  await json(review,owner,"PATCH",{action:"approve"});
  assert.equal((await call(profile,viewer)).status,200);
  assert.equal((await json(profile,viewer)).city,"");
  assert.equal((await json("/api/me",owner)).city,"Cidade anterior");
  const post=await json("/api/posts/"+old.id,viewer);
  assert.equal(post.author.city,"");
  assert.equal(post.content,"Arquivo antigo");
  assert.equal(post.place,"");
  assert.equal(db.prepare("SELECT place FROM posts WHERE id=?").get(old.id).place,"Cidade antiga");
  assert.deepEqual(await places(),[]);
  for (const options of [{},{story:true},{publishAt:new Date(Date.now()+60000).toISOString()}]) {
    const result=await call("/api/posts",owner,"POST",{content:"Rotina",place:"Novo lugar",...options});
    assert.equal(result.status,400);
  }
  assert.equal((await call("/api/posts",owner,"POST",{content:"Sem marcação"})).status,201);
  assert.ok((await send(owner,viewer)).ok);
  await json(review,owner,"PATCH",{action:"revoke"});
  assert.equal((await send(viewer,owner)).status,403);
});

test("reinício protege declarações antigas sem remover o cartão salvo",async()=>{
  const account=await register("anterior-menor");
  const id=account.user.id;
  await patch(account,{identity:{location:{age:"minor"}}});
  db.prepare("UPDATE users SET public_profile=1,show_on_map=1,latitude=1,longitude=2 WHERE id=?").run(id);
  const draft={title:"Anterior",description:"Somente eu",theme:"claro",links:[],published:false};
  await json("/api/me/card",account,"PUT",draft);
  db.prepare("UPDATE profile_cards SET published=1 WHERE user_id=?").run(id);
  installMinorSafeguards(db);
  installMinorSafeguards(db);
  const me=await json("/api/me",account);
  assert.equal(me.latitude,null);
  assert.equal(me.longitude,null);
  assert.equal(me.publicProfile,false);
  assert.equal(me.showOnMap,false);
  const card=await json("/api/me/card",account);
  assert.equal(card.title,"Anterior");
  assert.deepEqual((await json("/api/me/export",account)).profileCard,draft);
  const saved=db.prepare("SELECT * FROM profile_cards WHERE user_id=?").get(id);
  assert.equal(saved.description,"");
  assert.ok(saved.sealed.length>0);
  assert.equal(card.published,false);
});

test("a confirmação de faixa etária exige opção separada e nunca retira a proteção",async()=>{
  const person=await register("faixa-verificada"),id=person.user.id;
  const path="/api/me/identity-proof";
  const begin=async ageConsent=>new URL((await json(path,person,"POST",{consent:true,ageConsent})).url);
  const sign=(url,under_18)=>jwt.sign({
    nonce:url.searchParams.get("nonce"),name:person.user.name,identity_verified:true,under_18,
  },privateKey,{algorithm:"RS256",issuer:"https://verify.example.test",audience:"datatree-profile",expiresIn:300});
  const confirm=(url,age)=>call(path,person,"PUT",{proof:sign(url,age)});
  await patch(person,{publicProfile:true,showOnMap:true,latitude:10,longitude:10,
    identity:{skills:"Design",location:{age:"adult",marker:true}}});
  const nameOnly=await begin(false);
  assert.equal(nameOnly.searchParams.has("age_band"),false);
  assert.equal((await confirm(nameOnly,true)).status,400);
  const url=await begin(true);
  assert.equal(url.searchParams.get("age_band"),"under_18");
  assert.equal((await confirm(url,"true")).status,400);
  const before=await json("/api/me",person);
  assert.equal(before.identity.verified,false);
  assert.equal(before.publicProfile,true);
  const result=await confirm(url,true);
  assert.equal(result.status,200);
  assert.match(result.headers.get("cache-control"),/no-store/);
  assert.equal((await result.json()).protectedLocation.age,"minor");
  const proof=db.prepare("SELECT * FROM profile_proofs WHERE user_id=?").get(id);
  assert.equal(proof.nonce,null);
  assert.equal(proof.age_consent,0);
  assert.ok(proof.verified_scope);
  const after=await json("/api/me",person);
  assert.equal(after.identity.verified,true);
  assert.equal(after.identity.skills,"Design");
  assert.equal(after.showOnMap,false);
  assert.equal(after.latitude,null);
  assert.equal(after.longitude,null);
  assert.equal(after.identity.location.marker,false);
  await json(path,person,"DELETE");
  assert.equal((await confirm(await begin(true),false)).status,200);
  assert.equal((await json("/api/me",person)).identity.location.age,"minor");
  assert.equal((await call("/api/me/profile",person,"PATCH",{publicProfile:true})).status,400);
});

test("o selo e o desafio não sobrevivem à troca de autoridade",async()=>{
  const person=await register("autoridade-qa"),id=person.user.id;
  const path="/api/me/identity-proof";
  const {url}=await json(path,person,"POST",{consent:true});
  const proof=jwt.sign({nonce:new URL(url).searchParams.get("nonce"),name:person.user.name,identity_verified:true},
    privateKey,{algorithm:"RS256",issuer:"https://verify.example.test",audience:"datatree-profile",expiresIn:300});
  db.prepare("UPDATE profile_proofs SET challenge_scope='old' WHERE user_id=?").run(id);
  assert.equal((await call(path,person,"PUT",{proof})).status,400);
  db.prepare("UPDATE profile_proofs SET verified_until=?, verified_scope='old' WHERE user_id=?").run(Date.now()+86400000,id);
  assert.equal((await json("/api/me",person)).identity.verified,false);
  db.prepare("UPDATE profile_proofs SET verified_scope=NULL WHERE user_id=?").run(id);
  assert.equal((await json("/api/me",person)).identity.verified,false);
});

test("proteção revalida menções, melhores amigos, convites e edição em colaboração", async () => {
  const young=await register("autor-jovem"), owner=await register("autor-adulto");
  for (const [a,b] of [[owner,young],[young,owner]]) await json("/api/users/"+b.user.id+"/follow",a,"POST");
  const handle={username:young.user.username};
  const post=async(content, audience="profile")=>"/api/posts/"+(await json("/api/posts",owner,"POST",{content,audience})).id;
  const invite=(path)=>path+"/collaboration";
  const friends=async()=> (await json("/api/feed/preferences",owner)).friends;
  const mentions=async()=> (await json("/api/notifications",young)).filter(n=>n.message.includes("mencionou"));
  const mention=()=>post("Oi @"+young.user.username);
  await json("/api/feed/friends",owner,"PUT",handle);
  const privatePost=await post("Interno","close"), joint=await post("Em conjunto"), pending=await post("Convite");
  await json(invite(joint),owner,"PUT",handle);
  await json(invite(joint),young,"PUT",{accept:true});
  await json(invite(pending),owner,"PUT",handle);
  assert.equal((await json(privatePost,young)).content,"Interno");

  await patch(young,{identity:{location:{age:"minor"}}});
  const open=await mention();
  assert.equal((await mentions()).length,0);
  assert.deepEqual(await friends(),[]);
  assert.equal((await call(privatePost,young)).status,404);
  assert.equal((await call(invite(open),owner,"PUT",handle)).status,400);
  assert.equal((await call(invite(pending),young,"PUT",{accept:true})).status,400);
  const edit={editVersion:0,content:"Editado"};
  assert.equal((await call(joint,young,"PATCH",edit)).status,404);
  assert.deepEqual((await json(joint,owner)).collaborator,{unavailable:true});
  assert.equal((await json(joint,young)).collaborator,null);

  await json("/api/me/follow-requests",owner,"POST",handle);
  const review="/api/me/follow-requests/"+owner.user.id;
  await json(review,young,"PATCH",{action:"approve"});
  await mention();
  assert.equal((await mentions()).length,1);
  assert.equal((await friends())[0].id,young.user.id);
  assert.equal((await json(privatePost,young)).content,"Interno");
  assert.equal((await json(joint,young,"PATCH",edit)).content,"Editado");
  await json(review,young,"PATCH",{action:"revoke"});
  await mention();
  assert.equal((await mentions()).length,1);
  assert.equal((await call(joint,young,"PATCH",{...edit,editVersion:1})).status,404);
  assert.equal((await call(invite(joint),owner,"DELETE")).status,204);
});
