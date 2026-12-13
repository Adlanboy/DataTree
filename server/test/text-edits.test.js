import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test("propostas TXT exigem concessão atual, aprovação do titular e cota em cada conta",async t=>{
  const root=mkdtempSync(path.join(os.tmpdir(),"dt-proposals-"));
  Object.assign(process.env,{SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",DATA_DIR:path.join(root,"data"),
    UPLOAD_DIR:path.join(root,"uploads"),JWT_SECRET:randomUUID(),DATATREE_S3_ENABLED:"0",REDIS_URL:"",DATATREE_FCM_CREDENTIALS:""});
  const {db,app,closeEvents}=await import("../src/server.js");
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{closeEvents();server.close();db.close();rmSync(root,{recursive:true,force:true});});
  await once(server,"listening");
  const call=(route,user,method="GET",body) => {
    const json=body && !(body instanceof FormData);
    return fetch("http://127.0.0.1:"+server.address().port+route,{method,
      headers:{...(user?{Authorization:"Bearer "+user.token}:{}),...(json?{"Content-Type":"application/json"}:{})},
      body:json?JSON.stringify(body):body});
  };
  const password=randomUUID();
  const register=async username=>(await call("/api/auth/register",null,"POST",{
    name:username,username,email:username+"@example.org",password,
  })).json();
  const alice=await register("alicesnap"),bob=await register("bobsnap");
  const upload=async(user,content) => {
    const body=new FormData();
    body.append("file",new Blob([content],{type:"text/plain"}),"relatorio.txt");
    body.append("visibility","private");
    const response=await call("/api/files/upload",user,"POST",body);
    assert.equal(response.status,201);
    return response.json();
  };
  const original=await upload(alice,"original");
  const lib="/api/library",rootFile=lib+"/"+original.id;
  const edit=lib+"/received/"+original.id+"/text";
  const info=async user=>(await call(lib,user)).json();
  const grant=async mode=>assert.equal((await call(lib+"/grants",alice,"POST",{mode,fileId:original.id,username:"bobsnap"})).status,204);
  await grant("read");
  assert.equal((await call(edit,bob)).status,404);
  await grant("edit");
  assert.equal((await info(bob)).received[0].textEditable,true);
  const {text,base}=await (await call(edit,bob)).json();
  assert.equal(text,"original");
  const send=(text,ref=base)=>call(edit,bob,"POST",{text,base:ref});
  assert.equal((await send("mudança","invalido")).status,409);
  for (const invalid of [text,"#!arquivo","x\0y","á".repeat(32769)]) assert.equal((await send(invalid)).status,400);
  const copies=await Promise.all([send("novo"),send("novo")]);
  assert.deepEqual(copies.map(r=>r.status).sort(),[201,409]);
  assert.equal((await info(bob)).used,4);
  const id=(await info(alice)).edits[0].id;
  const review=rootFile+"/edits/"+id;
  assert.equal((await call(review,bob)).status,404);
  assert.equal((await call(review+"/accept",bob,"POST")).status,404);
  assert.deepEqual(await (await call(review,alice)).json(),{original:"original",suggestion:"novo"});
  const setSize=db.prepare("UPDATE files SET size_bytes=? WHERE id=?");
  const other=await upload(alice,"mais");
  setSize.run(1024**3,other.id);
  assert.equal((await call(review+"/accept",alice,"POST")).status,400);
  setSize.run(4,other.id);
  assert.equal((await call(review+"/accept",alice,"POST")).status,204);
  assert.equal((await call(review+"/accept",alice,"POST")).status,404);
  assert.equal((await info(bob)).used,0);
  assert.equal((await info(alice)).used,16);
  assert.equal((await call(rootFile+"/versions",bob)).status,404);
  assert.equal(await (await call(original.downloadUrl,alice)).text(),"original");
  const [v]=await (await call(rootFile+"/versions",alice)).json();
  const restored=await (await call(rootFile+"/versions/"+v.id+"/restore",alice,"POST")).json();
  assert.equal(restored.visibility,"private");
  assert.equal(await (await call(restored.downloadUrl,alice)).text(),"novo");
  const withdraw=await (await send("outra")).json();
  assert.equal((await call(edit+"/"+withdraw.id,bob,"DELETE")).status,204);
  const rejected=await (await send("novamente")).json();
  assert.equal((await call(rootFile+"/edits/"+rejected.id,alice,"DELETE")).status,204);
  const last=await (await send("revogar")).json();
  await grant("read");
  assert.equal((await call(rootFile+"/edits/"+last.id,alice)).status,404);
  assert.equal((await info(bob)).used,0);
  await grant("edit");
  assert.equal((await send("antiga")).status,409);
  const own=await upload(bob,"meu");
  setSize.run(1024**3,own.id);
  const fresh=await (await call(edit,bob)).json();
  assert.equal((await send("sem cota",fresh.base)).status,400);
});
