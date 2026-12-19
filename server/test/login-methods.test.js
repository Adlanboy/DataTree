import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { OAuth2Client } from "google-auth-library";

test("email, recuperação, alertas e vínculo Google sem tráfego externo",async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),"dt-methods-"));
  const sent=[];
  let deliveryFailure=true;
  t.mock.method(nodemailer,"createTransport",()=>({sendMail:async mail=>{if(deliveryFailure) throw Error("Entrega recusada");sent.push(mail);}}));
  // Keep the actual Google verifier. Only its network certificate lookup is isolated.
  const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
  const certs={local:publicKey.export({type:"spki",format:"pem"})};
  t.mock.method(OAuth2Client.prototype,"getFederatedSignonCertsAsync",async()=>({certs}));
  const now=Math.floor(Date.now()/1000);
  const identity=(claims={})=>({credential:jwt.sign({
    sub:"test-subject",email_verified:true,aud:"example",iss:"https://accounts.google.com",
    iat:now,exp:now+600,...claims
  },privateKey,{algorithm:"RS256",keyid:"local"})});
  Object.assign(process.env,{DATA_DIR:path.join(dir,"data"),UPLOAD_DIR:path.join(dir,"files"),SEED_DEMO:"false",
    DATATREE_USE_LOCAL_ENV:"false",DATATREE_S3_ENABLED:"0",DATATREE_FCM_CREDENTIALS:"",REDIS_URL:"",
    SMTP_URL:"smtps://example.invalid",MAIL_FROM:"test@example.org",GOOGLE_CLIENT_ID:"example",JWT_SECRET:randomUUID()});
  const {app,db,closeEvents}=await import("../src/server.js");
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{closeEvents();server.close();db.close();rmSync(dir,{recursive:true,force:true});});
  await once(server,"listening");
  const call=(endpoint,body,token)=>fetch("http://127.0.0.1:"+server.address().port+"/api"+endpoint,{
    method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,
    headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})}});
  const email="test@example.org",password=randomUUID();
  const data=await (await call("/auth/register",{email,password,name:"Account",username:"login-user"})).json();
  const verify="/me/security/verify";
  const code=()=>sent.at(-1).text.split("\n").at(-1);
  assert.equal((await call(verify,{},data.token)).status,503);
  assert.equal(db.prepare("SELECT count(*) AS n FROM email_codes").get().n,0);
  deliveryFailure=false;
  assert.equal((await call(verify,{},data.token)).status,204);
  const proof=code();
  assert.notEqual(db.prepare("SELECT hash FROM email_codes").get().hash,proof);
  assert.equal((await call(verify,{code:proof},data.token)).status,204);
  assert.equal((await call(verify,{code:proof},data.token)).status,400);
  assert.equal((await call("/auth/login",{email,password})).status,200);
  assert.match(sent.at(-1).subject,/Novo acesso/);
  const google=identity();
  assert.equal((await call("/auth/google",google)).status,401);
  assert.equal((await call("/me/security/google",{...google,password},data.token)).status,204);
  assert.equal((await call("/auth/google",google)).status,200);
  assert.equal((await call("/auth/google",{credential:"invalid"})).status,400);
  for (const credential of [null,{}, "a".repeat(16385)])
    assert.equal((await call("/auth/google",{credential})).status,400);
  const previousCert=certs.local;
  certs.local=generateKeyPairSync("rsa",{modulusLength:2048}).publicKey.export({type:"spki",format:"pem"});
  try {assert.equal((await call("/auth/google",google)).status,400);}
  finally {certs.local=previousCert;}
  for (const invalid of [
    {aud:"another-client"},{iss:"https://example.invalid"},{iat:now-7200,exp:now-3600},
    {email_verified:false},{email_verified:"false"},{sub:42},{sub:""},
  ]) assert.equal((await call("/auth/google",identity(invalid))).status,400);
  assert.equal((await call("/auth/google",identity({sub:"other-subject",email}))).status,401);
  const second=await (await call("/auth/register",{email:"next@example.org",password,name:"Another",username:"login-other"})).json();
  assert.equal((await call("/me/security/google",{...google,password},second.token)).status,400);
  const original=await call("/auth/google",google);
  assert.equal(original.status,200);
  assert.equal((await original.json()).user.id,data.user.id);
  assert.equal((await call("/me/security/google",{unlink:true,password},data.token)).status,204);
  assert.equal((await call("/auth/google",google)).status,401);
  assert.equal((await call("/auth/recover",{email})).status,204);
  const reset={email,password:randomUUID(),code:code()};
  const attempts=await Promise.all([call("/auth/reset",reset),call("/auth/reset",reset)]);
  assert.deepEqual(attempts.map(x=>x.status).sort(),[204,400]);
  assert.equal((await call("/me",null,data.token)).status,401);
  assert.equal((await call("/auth/login",{email,password})).status,401);
  assert.equal((await call("/auth/login",{email,password:reset.password})).status,200);
});
