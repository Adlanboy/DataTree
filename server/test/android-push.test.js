import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { fcmSender, installAndroidPush } from "../src/android-push.js";
import {installNotificationDelivery} from "../src/notifications.js";
import { migrate } from "../src/migrations.js";

async function setup(t, send, options={}) {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,banned_at TEXT,suspended_until TEXT)");
  migrate(db);
  for (const id of ["me", "other"]) {
    db.prepare("INSERT INTO users(id) VALUES(?)").run(id);
    db.prepare("INSERT INTO sessions(id,user_id,device,created_at,expires_at,revoked_at,last_seen) VALUES(?,?,?,0,?,NULL,0)").run(id, id, "device", Date.now() + 60000);
  }
  const auth = (req, res, next) => {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.user = { id: req.headers.authorization, jti: req.headers.authorization };
    next();
  };
  const app = express();
  app.use(express.json());
  const notify = installAndroidPush(app, { db, send, auth, secret: randomBytes(32), ...options });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); db.close(); });
  const request = (user, method = "GET", token) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/me/android-push`, {
      method, headers: { Authorization: user, "Content-Type": "application/json" },
      body: token && JSON.stringify({ token }),
    });
  return { db, request, notify };
}

test("Android opt-in requires FCM configuration, authentication and a live session", async (t) => {
  const { request } = await setup(t, null);
  assert.equal((await request("")).status, 401);
  assert.deepEqual(await (await request("me")).json(), { available: false, enabled: false });
  assert.equal((await request("me", "PUT", randomBytes(48).toString("hex"))).status, 503);
});

test("Android registration is encrypted, migrates devices and stops on revocation", async (t) => {
  const delivered = [];
  const { db, request, notify } = await setup(t, async (message) => { delivered.push(message); });
  const token = randomBytes(48).toString("hex");
  assert.equal((await request("unknown", "PUT", token)).status, 403);
  assert.equal((await request("me", "PUT", "invalid")).status, 400);
  assert.equal((await request("me", "PUT", token)).status, 204);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM android_push").get()).includes(token));
  assert.equal((await (await request("me")).json()).enabled, true);
  assert.equal((await (await request("other")).json()).enabled, false);
  await notify("other");
  assert.equal(delivered.length, 0);
  await Promise.all([notify("me"), notify("me")]);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].token, token);
  assert.deepEqual(delivered[0].notification, { title: "DataTree", body: "Você tem novas notificações." });
  await request("other", "PUT", token);
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, false);
  assert.equal(delivered.length, 1);
  await notify("other");
  assert.equal(delivered.length, 2);
  db.exec("UPDATE sessions SET revoked_at=1 WHERE id='other'");
  await notify("other");
  assert.equal(delivered.length, 2);
  assert.equal(db.prepare("SELECT * FROM android_push").get(), undefined);
});

test("Android push ignores restricted and expired accounts, handles unsubscribe and provider invalidation", async (t) => {
  const { db, request, notify } = await setup(t, async () => "remove");
  const register = () => request("me", "PUT", randomBytes(48).toString("hex"));
  await register();
  db.exec("UPDATE users SET banned_at='now'");
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, true);
  db.exec("UPDATE users SET banned_at=NULL");
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, false);
  await register();
  assert.equal((await request("me", "DELETE")).status, 204);
  assert.equal((await (await request("me")).json()).enabled, false);
  await register();
  db.exec("UPDATE sessions SET expires_at=1");
  await notify("me");
  assert.deepEqual(await (await request("me")).json(), { available: false, enabled: false });
});

test("o transporte FCM respeita Retry-After, expiração, erros definitivos e retirada do acesso",async()=>{
  const auth={getAccessToken:async()=>({token:randomBytes(32).toString("hex")})};
  const responses=[
    new Response(null,{status:429,headers:{"Retry-After":"2"}}),
    new Response(null,{status:503,headers:{"Retry-After":"80"}}),
    new Response(null,{status:500}),
    Response.json({error:{details:[{errorCode:"UNREGISTERED"}]}},{status:404}),
    Response.json({},{status:403}),
    Response.json({name:"received"}),
  ];
  const send=fcmSender("dt-test",auth,async (url,options)=>{
    assert.equal(url,"https://fcm.googleapis.com/v1/projects/dt-test/messages:send");
    assert.equal(options.method,"POST");
    assert.equal(options.redirect,"error");
    assert.ok(options.headers.Authorization.startsWith("Bearer "));
    assert.ok(options.signal instanceof AbortSignal);
    return responses.shift();
  });
  await send({},()=>false);
  assert.equal(responses.length,6);
  assert.deepEqual(await send({},()=>true),{retryMs:60000});
  assert.deepEqual(await send({},()=>true),{retryMs:80000});
  assert.deepEqual(await send({},()=>true),{retryMs:10000});
  assert.equal(await send({},()=>true),"remove");
  await assert.rejects(send({},()=>true),/recusado/);
  await send({},()=>true);
  assert.equal(responses.length,0);
});

test("repetições do push são limitadas e revalidam leitura, sessão e titular do dispositivo",async t=>{
  const pending=[],sent=[];
  let eligible=true,delay=10000;
  const {db,notify,request}=await setup(t,async (payload,active)=>{
    assert.ok(active());
    sent.push(payload);
    return {retryMs:delay};
  },{
    schedule:(task,wait)=>{pending.push({task,wait});},
    eligible:()=>eligible,
  });
  const token=randomBytes(32).toString("hex");
  await request("me","PUT",token);
  await notify("me","notice-1");
  await notify("me","notice-2");
  assert.equal(pending.length,1);
  assert.equal(sent.length,1);
  assert.ok(!JSON.stringify(sent).includes("notice-1"));
  assert.ok(pending[0].wait>=10000);
  await pending.shift().task();
  assert.ok(pending[0].wait>=20000);
  await pending.shift().task();
  assert.equal(sent.length,3);
  assert.equal(pending.length,0);
  delay=360000;
  await notify("me","notice-3");
  assert.equal(pending.length,0);
  delay=60000;
  await notify("me","notice-4");
  eligible=false;
  await pending.shift().task();
  assert.equal(sent.length,5);
  eligible=true;
  await notify("me","notice-5");
  await request("other","PUT",token);
  await pending.shift().task();
  assert.equal(sent.length,6);
  await notify("other","notice-6");
  db.exec("UPDATE sessions SET revoked_at=1 WHERE id='other'");
  await pending.shift().task();
  assert.equal(sent.length,7);
  assert.equal(pending.length,0);
});

test("a entrega considera apenas alertas confirmados, pendentes e permitidos ao abrir o canal",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,banned_at TEXT,suspended_until TEXT);
    INSERT INTO users(id) VALUES ('owner'),('author');
    CREATE TABLE notifications(id TEXT PRIMARY KEY,user_id TEXT,actor_id TEXT,type TEXT,
      message TEXT,link TEXT,created_at TEXT,read_at TEXT);
    CREATE TABLE chat_notification_mutes(owner_id TEXT,contact_id TEXT);`);
  migrate(db);
  db.prepare("INSERT INTO sessions(id,user_id,device,created_at,expires_at,last_seen) VALUES ('sid','owner','phone',0,?,0)")
    .run(Date.now()+60000);
  const app=express(), sent=[];
  let blocked=false,restricted=false,protectedDecision=null;
  app.use(express.json());
  const {createNotification}=installNotificationDelivery(app,{
    db,auth:(req,_res,next)=>{req.user={id:"owner",jti:"sid"};next();},
    secret:randomBytes(32),id:()=>randomBytes(12).toString("hex"),now:()=>new Date().toISOString(),
    liveEvents:{signal(){}},blocked:()=>blocked,restricted:()=>restricted,protectedContact:()=>protectedDecision,
    pushSender:async payload=>{sent.push(payload);},
  });
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  const result=await fetch("http://127.0.0.1:"+server.address().port+"/api/me/android-push",{
    method:"PUT",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({token:randomBytes(48).toString("hex")}),
  });
  assert.equal(result.status,204);
  const create=(type="like")=>createNotification("owner","author",type,"Mensagem interna");
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  assert.throws(db.transaction(()=>{create();throw Error("rollback");}),/rollback/);
  await tick();
  create();
  db.exec("UPDATE notifications SET read_at='now'");
  await tick();
  create();
  blocked=true;
  await tick();
  blocked=false;
  create();
  restricted=true;
  await tick();
  restricted=false;
  create();
  db.exec("INSERT INTO muted_notifications VALUES ('owner','like')");
  await tick();
  createNotification("owner","author","message","Convite","space:private");
  protectedDecision=false;
  await tick();
  const count=db.prepare("SELECT count(*) n FROM notifications");
  const before=count.get().n;
  create("message");
  assert.equal(count.get().n,before);
  protectedDecision=null;
  create("message");
  db.exec("INSERT INTO chat_notification_mutes VALUES ('owner','author')");
  await tick();
  assert.equal(sent.length,0);
  create("follow");
  await tick();
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].notification,{title:"DataTree",body:"Você tem novas notificações."});
});
