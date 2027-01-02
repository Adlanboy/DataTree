import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { once } from "node:events";
import { mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test("versões binárias privadas, exclusão, restauração e cota",async t => {
  const root=mkdtempSync(path.join(os.tmpdir(),"dt-snapshots-"));
  const uploads=path.join(root,"uploads");
  Object.assign(process.env,{SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",DATA_DIR:path.join(root,"data"),
    UPLOAD_DIR:uploads,JWT_SECRET:randomUUID(),DATATREE_S3_ENABLED:"0",REDIS_URL:"",DATATREE_FCM_CREDENTIALS:""});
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
    body.append("visibility","public");
    const response=await call("/api/files/upload",user,"POST",body);
    assert.equal(response.status,201);
    return response.json();
  };
  const a=await upload(alice,"version1"),b=await upload(alice,"version2"),outside=await upload(bob,"version3");
  const versions=file=>"/api/library/"+file.id+"/versions";
  const usage=async()=>(await (await call("/api/library",alice)).json()).used;
  const route=versions(a);
  assert.equal((await call(route)).status,401);
  assert.equal((await call(route,bob)).status,404);
  assert.equal((await call(route,bob,"POST",{})).status,404);
  assert.equal((await call(route,alice,"POST",{sourceId:outside.id})).status,404);
  const attempts=await Promise.all([call(route,alice,"POST",{}),call(route,alice,"POST",{})]);
  assert.equal(attempts.filter(r=>r.status===201).length,1);
  assert.ok(attempts.every(r=>[201,409,429].includes(r.status)));
  const [first]=await attempts.find(r=>r.status===201).json();
  assert.deepEqual(Object.keys(first).sort(),["at","id","name","size"]);
  assert.equal((await call(route,alice,"POST",{})).status,409);
  const [second]=await (await call(route,alice,"POST",{sourceId:b.id})).json();
  assert.notEqual(first.id,second.id);
  assert.equal(await usage(),32);
  const restore=route+"/"+second.id+"/restore";
  assert.equal((await call(restore,bob,"POST")).status,404);
  assert.equal((await call(versions(b)+"/"+second.id+"/restore",alice,"POST")).status,404);
  assert.equal((await call(route+"/"+second.id,bob,"DELETE")).status,404);
  const size=db.prepare("UPDATE files SET size_bytes=? WHERE id=?");
  size.run(1024**3,a.id);
  assert.equal((await call(restore,alice,"POST")).status,400);
  size.run(8,a.id);
  await call("/api/files/"+b.id,alice,"DELETE");
  await call("/api/library/trash/"+b.id,alice,"DELETE");
  const restored=await (await call(restore,alice,"POST")).json();
  assert.equal(restored.visibility,"private");
  assert.equal(restored.folder,"");
  assert.equal(await (await call(restored.downloadUrl,alice)).text(),"version2");
  assert.equal((await call(restored.downloadUrl,bob)).status,403);
  assert.equal(await (await call(a.downloadUrl,alice)).text(),"version1");
  assert.equal(await usage(),32);
  const stored=id=>db.prepare("SELECT stored_name FROM file_snapshots WHERE id=?").get(id).stored_name;
  const binary=stored(second.id);
  writeFileSync(path.join(uploads,binary),"modified");
  assert.equal((await call(restore,alice,"POST")).status,409);
  assert.equal(await usage(),32);
  assert.equal((await call(route+"/"+second.id,alice,"DELETE")).status,204);
  assert.ok(db.prepare("SELECT 1 FROM erasure_queue WHERE name=?").get(binary));
  assert.equal(await usage(),24);
  await call("/api/files/"+a.id,alice,"DELETE");
  assert.equal((await call(route,alice)).status,404);
  const recovered=await (await call("/api/library/trash/"+a.id+"/restore",alice,"POST")).json();
  assert.deepEqual(await (await call(versions(recovered),alice)).json(),[first]);
  await call("/api/files/"+recovered.id,alice,"DELETE");
  await call("/api/library/trash/"+recovered.id,alice,"DELETE");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM file_snapshots").get().n,0);
  assert.equal(await usage(),8);
  const [last]=await (await call(versions(restored),alice,"POST",{})).json();
  const location=path.join(uploads,stored(last.id));
  assert.ok(existsSync(location));
  assert.equal((await call("/api/me/security/account",alice,"DELETE",{password,confirmation:"EXCLUIR @alicesnap"})).status,204);
  assert.ok(!existsSync(location));
  assert.equal(await (await call(outside.downloadUrl,bob)).text(),"version3");
});

test("a restauração de piloto conserva o conteúdo binário das versões",t=>{
  const root=mkdtempSync(path.join(os.tmpdir(),"dt-restore-versions-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const data=path.join(root,"data"),uploads=path.join(root,"uploads");
  mkdirSync(data); mkdirSync(uploads);
  const db=new Database(path.join(data,"datatree.sqlite"));
  db.exec(`CREATE TABLE files(stored_name TEXT);
    CREATE TABLE file_snapshots(stored_name TEXT);
    INSERT INTO file_snapshots VALUES('historical');`);
  db.close();
  const run=(command,...args)=>spawnSync(process.execPath,[
    fileURLToPath(new URL("../src/"+command+"-pilot.js",import.meta.url)),...args],{
    encoding:"utf8",env:{...process.env,PILOT_DATA_DIR:data,PILOT_UPLOAD_DIR:uploads},
  });

  writeFileSync(path.join(uploads,"historical"),"binary");
  const backup=path.join(root,"backup"),restored=path.join(root,"restored");
  assert.equal(run("backup",backup).status,0);
  const restoredResult=run("restore",backup,restored);
  assert.equal(restoredResult.status,0,restoredResult.stderr);
  assert.equal(readFileSync(path.join(restored,"uploads","historical"),"utf8"),"binary");
});
