import {test,after,before} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import {mkdtempSync,rmSync,existsSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {WebSocket} from "ws";
import {TOTP} from "otpauth";
import {migrate} from "../src/migrations.js";

const root=mkdtempSync(path.join(tmpdir(),"dt-security-"));
const seen=[];
let onProviderRequest;
const provider=createServer(async(req,res)=>{
  let body="";
  for await (const chunk of req) body+=chunk;
  seen.push(JSON.parse(body));
  onProviderRequest?.();
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify({choices:[{message:{content:"TEST RESPONSE"}}]}));
});
const start=async server=>{
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  return "http://127.0.0.1:"+server.address().port;
};
let db,server,url,closeEvents;
before(async()=>{
  Object.assign(process.env,{DATA_DIR:path.join(root,"data"),UPLOAD_DIR:path.join(root,"uploads"),SEED_DEMO:"false",
    DATATREE_USE_LOCAL_ENV:"false",JWT_SECRET:randomBytes(48).toString("hex"),WEBAUTHN_ORIGIN:"http://localhost:5173",
    ROOT_AI_URL:await start(provider),ROOT_AI_MODEL:"test",ROOT_AI_PROTOCOL:"openai",ROOT_AI_KEY:"",ROOT_AI_DAILY:"3"});
  for(const name of ["SMTP_URL","GOOGLE_CLIENT_ID","DATATREE_FCM_CREDENTIALS","DATATREE_S3_ENABLED"]) delete process.env[name];
  const api=await import("../src/server.js");
  db=api.db;closeEvents=api.closeEvents;server=createServer(api.app);api.bindLive(server);url=await start(server);
});
after(()=>{
  closeEvents?.();server?.close();provider.close();db?.close();rmSync(root,{recursive:true,force:true});
});
async function call(route,token,body,method=body?"POST":"GET") {
  const headers=token?{authorization:"Bearer "+token}:{};
  if (body) headers["content-type"]="application/json";
  const res=await fetch(url+"/api"+route,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=res.headers.get("content-type")?.includes("json")?await res.json():null;
  return {status:res.status,data};
}
const password=randomBytes(20).toString("hex");
const creds=name=>({email:name+"@example.org",password});
async function register(username) {
  const res=await call("/auth/register",null,{name:username,username,...creds(username)});
  assert.equal(res.status,201);return res.data;
}
const security="/me/security";
test("migrations are idempotent and revocation invalidates only the selected session",async()=>{
  const a=await register("one"),b=await register("two");
  migrate(db);
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
  const other=(await call("/auth/login",null,creds("one"))).data;
  const snapshot=(await call(security,a.token)).data;
  assert.equal(snapshot.sessions.length,2);assert.equal(snapshot.events.length,2);
  const target=security+"/sessions/"+snapshot.sessions.find(s=>!s.current).id;
  assert.equal((await call(target,b.token,null,"DELETE")).status,404);
  assert.equal((await call(target,a.token,null,"DELETE")).status,204);
  assert.equal((await call("/me",other.token)).status,401);
  assert.equal((await call("/me",a.token)).status,200);
  const pk=await call(security+"/passkey/options",a.token,{password});
  assert.equal(pk.data.options.rp.id,"localhost");
  assert.equal((await call(security+"/passkey",a.token,{key:pk.data.key,response:{}})).status,400);
});
test("TOTP uses encrypted storage, rejects replay and invalidates other sessions",async()=>{
  const a=await register("factor");
  const other=(await call("/auth/login",null,creds("factor"))).data;
  const setup=(await call(security+"/otp/start",a.token,{password})).data;
  const totp=new TOTP({secret:setup.key});
  const otp=totp.generate();
  assert.equal((await call(security+"/otp/enable",a.token,{otp})).status,204);
  assert.ok(!db.prepare("SELECT totp FROM account_security WHERE user_id=?").get(a.user.id).totp.includes(setup.key));
  assert.equal((await call("/me",other.token)).status,401);
  assert.equal((await call("/auth/login",null,{...creds("factor"),otp})).data.code,"OTP_REQUIRED");
  const future=totp.generate({timestamp:Date.now()+30000});
  assert.equal((await call("/auth/login",null,{...creds("factor"),otp:future})).status,200);
});
test("WebSocket only signals the account and closes after revocation", {timeout:8000},async()=>{
  const a=await register("socket"), b=await register("friend");
  const peer=new WebSocket(url.replace("http","ws")+"/api/live");
  await once(peer,"open");peer.send(a.token);
  assert.equal((await once(peer,"message"))[0].toString(),"resync");
  const update=once(peer,"message");
  await call("/users/"+a.user.id+"/follow",b.token,{});
  assert.equal((await update)[0].toString(),"notifications");
  await call(security+"/sessions/current",a.token,null,"DELETE");
  const closed=once(peer,"close");
  await call("/users/"+a.user.id+"/follow",b.token,{});
  await call("/users/"+a.user.id+"/follow",b.token,{});
  await closed;
});
test("ROOT AI requires bilateral consent and excludes ephemeral messages, history and quota are private",async()=>{
  const a=await register("roota"),b=await register("rootb");
  const send=db.prepare("INSERT INTO messages(id,sender_id,receiver_id,text,created_at,expires_at) VALUES(?,?,?,?,?,?)");
  send.run("first",a.user.id,b.user.id,"ordinary",new Date().toISOString(),null);
  send.run("second",b.user.id,a.user.id,"excluded",new Date().toISOString(),"2099-01-01");
  const base="/assistant",body={operation:"conversation",provider:process.env.ROOT_AI_URL,contactId:b.user.id,consent:true,save:true};
  const allow=(from,to)=>call(base+"/contacts/"+to.user.id,from.token,{allow:true,provider:body.provider},"PUT");
  assert.equal((await allow(a,b)).status,204);
  assert.equal((await call(base,a.token,body)).status,403);
  assert.equal(seen.length,0);
  await allow(b,a);
  assert.equal((await call(base,a.token,body)).data.answer,"TEST RESPONSE");
  assert.match(JSON.stringify(seen),/ordinary/);assert.doesNotMatch(JSON.stringify(seen),/excluded/);
  assert.equal((await call(base,a.token)).data.history.length,0);
  const single={...body,operation:"ask",question:"teste",contactId:null};
  assert.equal((await call(base,a.token,{...single,consent:false})).status,403);
  assert.equal((await call(base,a.token,single)).status,200);
  assert.equal((await call(base,a.token)).data.history.length,1);
  assert.equal((await call(base,b.token)).data.history.length,0);
  await call(base,a.token,single);
  await call(base+"/history",a.token,null,"DELETE");
  assert.equal((await call(base,a.token,single)).status,429);
  assert.equal((await call(base,a.token)).data.history.length,0);
});
test("ROOT AI discards stale private searches and never saves matches",async()=>{
  for (const operation of ["posts","find"]) {
    const a=await register("search"+operation);
    const search=()=>call("/assistant",a.token,{operation,provider:process.env.ROOT_AI_URL,consent:true,save:true,question:"buscar"});
    assert.equal((await search()).status,400);
    if(operation==="posts"){
      db.prepare("INSERT INTO posts(id,author_id,content,created_at) VALUES(?,?,?,?)")
        .run("internal-post-id",a.user.id,"itemprivado",new Date().toISOString());
    }else{
      const form=new FormData();
      form.set("file",new Blob(["confidencial"],{type:"text/plain"}),"itemprivado.txt");
      assert.equal((await fetch(url+"/api/files/upload",{method:"POST",headers:{authorization:"Bearer "+a.token},body:form})).status,201);
    }
    assert.equal((await search()).status,200);
    assert.match(JSON.stringify(seen.at(-1)),/itemprivado/);
    assert.doesNotMatch(JSON.stringify(seen.at(-1)),/internal-post-id|confidencial/);
    onProviderRequest=()=>db.prepare(operation==="posts" ?
      "UPDATE posts SET removed_at='2025-01-01' WHERE author_id=?" :
      "UPDATE files SET original_name='novo.txt' WHERE owner_id=?").run(a.user.id);
    try {assert.equal((await search()).status,403);}
    finally {onProviderRequest=undefined;}
    assert.deepEqual((await call("/assistant",a.token)).data.history,[]);
  }
});
test("self erasure requires proof and deletes only owned files and data",async()=>{
  const a=await register("erase"),b=await register("preserve");
  const form=new FormData();
  form.set("file",new Blob(["temporary"],{type:"text/plain"}),"fixture.txt");
  const uploaded=await fetch(url+"/api/files/upload",{method:"POST",headers:{authorization:"Bearer "+a.token},body:form});
  assert.equal(uploaded.status,201);
  const file=path.join(root,"uploads",db.prepare("SELECT stored_name FROM files WHERE owner_id=?").get(a.user.id).stored_name);
  const erase=confirmation=>call(security+"/account",a.token,{password,confirmation},"DELETE");
  assert.equal((await erase("EXCLUIR @preserve")).status,400);
  assert.ok(existsSync(file));
  assert.equal((await erase("EXCLUIR @erase")).status,204);
  assert.equal(existsSync(file),false);
  assert.equal((await call("/me",a.token)).status,401);
  assert.equal((await call("/me",b.token)).status,200);
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
});
test("repeated login failures are throttled and recovery is closed without SMTP",async()=>{
  for(let i=0;i<10;i++) assert.equal((await call("/auth/login",null,creds("limit"))).status,401);
  assert.equal((await call("/auth/login",null,creds("limit"))).status,429);
  assert.equal((await call("/auth/recover",null,creds("limit"))).status,503);
});

test("contrato OpenAPI descreve rotas reais e métricas são exclusivas de Dev",async()=>{
  const a=await register("operations");
  assert.equal((await call("/ready")).data.ok,true);
  assert.equal((await call("/openapi.json")).status,401);
  const contract=(await call("/openapi.json",a.token)).data;
  assert.equal(contract.openapi,"3.1.0");
  const download=contract.paths["/api/files/{id}/download"].get;
  assert.ok(download.parameters.some(p=>p.in==="header"&&p.name==="Range"));
  assert.deepEqual(download.security,[{bearer:[]}]);
  assert.ok(download.responses["206"] && download.responses["416"]);
  const ids=new Set();
  for(const [path,route] of Object.entries(contract.paths)){
    const params=Array.from(path.matchAll(/\{(\w+)\}/g),match=>match[1]);
    for(const op of Object.values(route)){
      assert.ok(op.operationId&&!ids.has(op.operationId),op.operationId);
      ids.add(op.operationId);
      assert.deepEqual(op.parameters.filter(p=>p.in==="path"&&p.required).map(p=>p.name),params);
      assert.ok(op.responses["2XX"]);
    }
  }
  const body=(path,method="post")=>contract.paths[path][method].requestBody.content;
  assert.ok(body("/api/auth/reset")["application/json"].schema.properties.code.writeOnly);
  assert.ok(body("/api/upload-parts/{key}/{offset}","put")["application/octet-stream"]);
  assert.ok(body("/api/shared-files/{token}")["application/x-www-form-urlencoded"]);
  assert.ok(body("/api/assistant/contacts/{id}","put")["application/json"].schema.properties.allow);
  assert.ok(!contract.paths["/api/files/{id}/share"].delete.requestBody);
  assert.deepEqual(contract.paths["/api/me"].get.security,[{bearer:[]}]);
  assert.ok(contract.paths["/api/files/{id}/stream"].get.security[0].mediaCookie);
  assert.equal((await call("/operations",a.token)).status,403);
  db.prepare("UPDATE users SET account_role='dev' WHERE id=?").run(a.user.id);
  assert.ok((await call("/operations",a.token)).data.requests>0);
});

test("TURN opcional entrega credenciais temporárias e não inclui o segredo",async()=>{
  const {iceServers}=await import("../src/ice.js");
  const env={DATATREE_TURN_URL:"turns:relay.example.org:5349?transport=tcp",DATATREE_TURN_SECRET:randomBytes(32).toString("hex")};
  assert.deepEqual(iceServers(false,env),[]);
  const [entry]=iceServers(true,env);
  assert.equal(entry.urls,env.DATATREE_TURN_URL);
  assert.ok(Number(entry.username.split(":")[0])>Date.now()/1000);
  assert.notEqual(entry.credential,iceServers(true,env)[0].credential);
  assert.equal(JSON.stringify(entry).includes(env.DATATREE_TURN_SECRET),false);
});

test("antispam por autor preserva reenvio idempotente e recusa repetição entre canais",async()=>{
  const a=await register("repeat"),b=await register("recipient");
  const text="https://example.org/test";
  const send=()=>fetch(url+"/api/messages",{method:"POST",
    headers:{authorization:"Bearer "+a.token,"Content-Type":"application/json","X-Message-Key":"a".repeat(32)},
    body:JSON.stringify({to:b.user.id,text})});
  assert.equal((await send()).status,201);
  for (let i=0;i<4;i++) assert.equal((await call("/posts",a.token,{content:text})).status,201);
  assert.equal((await send()).status,200);
  const refused=await call("/messages",a.token,{to:b.user.id,text:"  HTTPS://example.org/\u200btest "});
  assert.equal(refused.status,429);
  assert.equal(refused.data.code,"REPEATED_TEXT");
  assert.equal(db.prepare("SELECT count(*) n FROM messages WHERE sender_id=?").get(a.user.id).n,1);
  assert.equal((await call("/posts",b.token,{content:text})).status,201);
  assert.equal((await call("/messages",a.token,{to:a.user.id,text})).status,201);
  assert.equal((await call("/posts",a.token,{content:"Outro assunto"})).status,201);
});

test("expiração do filtro não depende de novas mensagens nem prolonga a restrição",async()=>{
  const {createRepetitionFilter}=await import("../src/security/spam.js");
  let time=0;
  const check=createRepetitionFilter({clock:()=>time});
  for(let i=0;i<5;i++) assert.equal(check("alpha","texto longo ".repeat(6)),0);
  assert.equal(check("alpha","texto longo ".repeat(6)),120);
  time=119999;
  assert.equal(check("alpha","texto longo ".repeat(6)),1);
  time=120000;
  assert.equal(check("alpha","texto longo ".repeat(6)),0);
});

test("recurso privado exige credenciais atuais, decisão única de Dev e registro sem conteúdo",async()=>{
  const user=await register("apelante"), dev=await register("avaliador"), staff=await register("mediador");
  const proof=creds("apelante");
  const submit="/auth/appeal", check=submit+"/status";
  const message="Revisem meu caso particular", decision="Revisão recebida, restrição mantida";
  assert.equal((await call(submit,null,{...proof,message})).status,403);
  db.prepare("UPDATE users SET banned_at=? WHERE id=?").run(new Date().toISOString(),user.user.id);
  db.prepare("UPDATE users SET account_role='dev' WHERE id=?").run(dev.user.id);
  db.prepare("UPDATE users SET account_role='staff' WHERE id=?").run(staff.user.id);
  assert.equal((await call(check,null,{...proof,password:"errada"})).status,403);
  assert.equal((await call(submit,null,{...proof,message})).status,204);
  assert.equal((await call(submit,null,{...proof,message})).status,400);
  assert.equal((await call(check,null,proof)).data.appeal.decision,null);
  const route="/appeals";
  assert.equal((await call(route,staff.token)).status,403);
  const queue=(await call(route,dev.token)).data;
  assert.equal(queue[0].message,message);
  assert.equal(queue[0].sealed,undefined);
  const review=route+"/"+queue[0].id;
  assert.equal((await call(review,staff.token,{decision},"PATCH")).status,403);
  const results=await Promise.all([1,2].map(()=>call(review,dev.token,{decision,shareDecision:true},"PATCH")));
  assert.deepEqual(results.map(r=>r.status).sort(),[204,404]);
  const row=db.prepare("SELECT * FROM appeals WHERE id=?").get(queue[0].id);
  assert.equal(row.message,"");
  assert.equal(row.decision,null);
  assert.ok(row.sealed);
  const log=db.prepare("SELECT * FROM moderation_log WHERE action='review-appeal'").all();
  assert.equal(log.length,1);
  assert.equal(log[0].actor_id,dev.user.id);
  assert.equal(log[0].target_id,user.user.id);
  assert.ok(!JSON.stringify(log).includes(decision));
  const status=(await call(check,null,proof)).data.appeal;
  assert.equal(status.decision,decision);
  assert.deepEqual(Object.keys(status).sort(),["createdAt","decision","reviewedAt"]);
  assert.equal((await call(security,staff.token)).data.appeal,null);
  db.prepare("UPDATE users SET banned_at=NULL WHERE id=?").run(user.user.id);
  assert.equal((await call(check,null,proof)).status,403);
  assert.deepEqual((await call(security,user.token)).data.appeal,status);
  db.prepare("UPDATE users SET banned_at=? WHERE id=?").run(new Date().toISOString(),user.user.id);
  assert.equal((await call(submit,null,{...proof,message})).status,204);
  const latest=(await call(route,dev.token)).data[0];
  assert.equal((await call(route+"/"+latest.id,dev.token,{decision:"Nota interna"},"PATCH")).status,204);
  assert.equal((await call(check,null,proof)).status,429);
  db.prepare("UPDATE users SET banned_at=NULL WHERE id=?").run(user.user.id);
  const result=(await call(security,user.token)).data.appeal;
  assert.ok(result.reviewedAt);
  assert.equal(result.decision,null);
});
