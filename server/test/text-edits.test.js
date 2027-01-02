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
  await t.test("arquivos e pastas exigem consentimento atual de cada conta protegida",async()=>{
    const owner=await register("donopasta"), recipient=await register("leitortxt");
    const lib="/api/library";
    const info=async who=>(await call(lib,who)).json();
    const file=await upload(owner,"original");
    const folder="Projetos";
    const copy=await (await call(lib+"/"+file.id+"/copy",owner,"POST",{folder})).json();
    assert.ok(copy.id);
    const share=target=>call(lib+"/grants",owner,"POST",{username:recipient.user.username,mode:"edit",...target});
    assert.equal((await share({fileId:file.id})).status,204);
    assert.equal((await share({folder})).status,204);
    const received=lib+"/received/"+file.id;
    const {base}=await (await call(received+"/text",recipient)).json();
    const proposal=await (await call(received+"/text",recipient,"POST",{text:"revisão",base})).json();
    assert.ok(proposal.id);
    const review=lib+"/"+file.id+"/edits/"+proposal.id;
    const downloads=(await info(recipient)).received.map(row=>row.downloadUrl);
    assert.equal(downloads.length,2);
    const mark=async who=>assert.equal((await call("/api/me/profile",who,"PATCH",{identity:{location:{age:"minor"}}})).status,200);
    const approve=async (who,other)=>{
      assert.equal((await call("/api/me/follow-requests",other,"POST",{username:who.user.username})).status,202);
      assert.equal((await call("/api/me/follow-requests/"+other.user.id,who,"PATCH",{action:"approve"})).status,200);
    };
    async function hidden() {
      assert.deepEqual((await info(recipient)).received,[]);
      assert.deepEqual((await info(owner)).edits,[]);
      for(const url of downloads) assert.equal((await call(url,recipient)).status,404);
      assert.equal((await call(received,recipient,"PATCH",{description:"bloqueado"})).status,404);
      assert.equal((await call(received+"/text",recipient)).status,404);
      assert.equal((await call(received+"/text",recipient,"POST",{text:"outra",base})).status,404);
      assert.equal((await call(review,owner)).status,404);
      assert.equal((await call(review+"/accept",owner,"POST")).status,404);
    }
    await mark(recipient);
    await hidden();
    const denied=await share({fileId:file.id});
    const unknown=await call(lib+"/grants",owner,"POST",{username:"ausente",mode:"edit",fileId:file.id});
    assert.equal(denied.status,404);
    assert.deepEqual(await denied.json(),await unknown.json());
    await approve(recipient,owner);
    await hidden(); // One-way approval is insufficient.
    assert.ok((await call("/api/users/"+owner.user.id+"/follow",recipient,"POST")).ok);
    assert.equal((await info(recipient)).received.length,2);
    await mark(owner);
    await hidden();
    assert.equal((await share({folder})).status,404);
    await approve(owner,recipient);
    assert.equal((await info(recipient)).received.length,2);
    assert.equal((await (await call(review,owner)).json()).suggestion,"revisão");
    assert.equal((await call("/api/me/follow-requests/"+owner.user.id,recipient,"PATCH",{action:"revoke"})).status,200);
    await hidden();
    // Owners retain the right to revoke grants without re-establishing contact.
    const grants=(await info(owner)).grants;
    assert.equal(grants.length,2);
    for(const {id} of grants) assert.equal((await call(lib+"/grants/"+id,owner,"DELETE")).status,204);
    assert.deepEqual((await info(owner)).grants,[]);
    assert.equal(await (await call(file.downloadUrl,owner)).text(),"original");
  });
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
