import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { createReplicas, replicaConfig } from "../src/file-replicas.js";

test("sem configuração não há cliente e produção proíbe HTTP", () => {
  assert.equal(replicaConfig({}), null);
  assert.throws(() => replicaConfig({ DATATREE_S3_ENABLED: "1", DATATREE_S3_ENDPOINT: "http://localhost:9000", NODE_ENV: "production" }),/HTTPS/);
  assert.throws(() => replicaConfig({ DATATREE_S3_ENABLED: "1" }), /incompleta/);
});

test("S3 local exige consentimento, verifica integridade e remove a cópia ao revogar ou excluir", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "dt-storage-"));
  let stored, auth, receivedPath, requests = 0;
  const server = createServer(async (req,res) => {
    requests++;
    auth = req.headers.authorization;
    receivedPath = req.url;
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      stored = Buffer.concat(chunks);
      res.end();
    } else if (req.method === "GET") res.end(stored);
    else if (req.method === "DELETE") { stored = undefined; res.writeHead(204); res.end(); }
    else { res.writeHead(400); res.end(); }
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const config = replicaConfig({
    DATATREE_S3_ENABLED:"1", DATATREE_S3_ENDPOINT:"http://127.0.0.1:" + server.address().port,
    DATATREE_S3_REGION:"us-east-1", DATATREE_S3_PROVIDER:"Local", DATATREE_S3_BUCKET:"test-objects",
    DATATREE_S3_ACCESS_KEY_ID:randomBytes(16).toString("hex"), DATATREE_S3_SECRET_ACCESS_KEY:randomBytes(24).toString("hex"),
  });
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE files(id TEXT PRIMARY KEY,owner_id TEXT,stored_name TEXT,size_bytes INTEGER);
    INSERT INTO users VALUES('a'),('b');
    INSERT INTO files VALUES('f','a','privatefile',4);`);
  const replicas = createReplicas(db,temp,config);
  t.after(async () => { replicas.close(); server.close(); db.close(); await fs.rm(temp,{recursive:true,force:true}); });
  const file = path.join(temp,"privatefile");
  await fs.writeFile(file,"test");
  await replicas.drain();
  assert.equal(requests,0);
  replicas.setEnabled("a",true);
  await replicas.drain();
  assert.equal(replicas.status("a").ready,1);
  assert.equal(stored.toString(),"test");
  assert.match(auth,/^AWS4-HMAC-SHA256/);
  assert(!receivedPath.includes("privatefile"));
  assert.equal(await replicas.restore("a","f"),false);
  await fs.unlink(file);
  assert.equal(await replicas.restore("b","f"),false);
  stored = Buffer.from("bad!");
  await assert.rejects(replicas.restore("a","f"),/divergente/);
  await assert.rejects(fs.access(file));
  stored = Buffer.from("test");
  const before=requests;
  const restores=await Promise.all(Array.from({length:8},()=>replicas.restore("a","f")));
  assert.ok(restores.every(Boolean));
  assert.equal(requests,before+1);
  assert.equal(await fs.readFile(file,"utf8"),"test");
  replicas.setEnabled("a",false);
  await replicas.drain();
  assert(!stored);
  replicas.setEnabled("a",true);
  await replicas.drain();
  assert(stored);
  db.prepare("DELETE FROM files WHERE id='f'").run();
  await replicas.drain();
  assert(!stored);
});

test("prévia e download recuperam só para o titular e respeitam revogação em curso",async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"dt-api-replica-"));
  const uploads=path.join(root,"files");
  let object, reads=0, onRead;
  const storage=createServer(async(req,res)=>{
    if(req.method==="PUT") {
      const parts=[];
      for await(const part of req) parts.push(part);
      object=Buffer.concat(parts);
    } else if(req.method==="GET"){
      reads++;
      await onRead?.();
      return res.end(object);
    }
    res.end();
  });
  storage.listen(0,"127.0.0.1");
  await once(storage,"listening");
  let closePilot;
  t.after(async()=>{
    closePilot?.();
    storage.close();
    await fs.rm(root,{recursive:true,force:true,maxRetries:3});
  });
  Object.assign(process.env,{SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",DATA_DIR:path.join(root,"data"),
    UPLOAD_DIR:uploads,JWT_SECRET:randomBytes(32).toString("hex"),DATATREE_S3_ENABLED:"1",REDIS_URL:"",
    DATATREE_S3_ENDPOINT:"http://127.0.0.1:"+storage.address().port,DATATREE_S3_REGION:"us-east-1",
    DATATREE_S3_PROVIDER:"Local",DATATREE_S3_BUCKET:"test-objects",DATATREE_S3_ACCESS_KEY_ID:randomBytes(16).toString("hex"),
    DATATREE_S3_SECRET_ACCESS_KEY:randomBytes(24).toString("hex")});
  const {app,db,closeEvents}=await import("../src/server.js");
  const api=app.listen(0,"127.0.0.1");
  await once(api,"listening");
  closePilot=()=>{closeEvents();api.close();db.close();};
  const call=(route,user,method="GET",body)=>{
    const json=body && !(body instanceof FormData);
    return fetch("http://127.0.0.1:"+api.address().port+"/api"+route,{method,
      headers:{...(user?{authorization:"Bearer "+user.token}:{}),...(json?{"content-type":"application/json"}:{})},
      body:json?JSON.stringify(body):body});
  };
  const register=async username=>(await call("/auth/register",null,"POST",{
    username,name:username,email:username+"@example.org",password:randomBytes(24).toString("hex")
  })).json();
  const owner=await register("ownerbackup"), outsider=await register("guestbackup");
  const form=new FormData();
  form.append("file",new Blob(["texto privado"],{type:"text/plain"}),"notas.txt");
  form.append("visibility","private");
  const {id}=await (await call("/files/upload",owner,"POST",form)).json();
  const local=path.join(uploads,db.prepare("SELECT stored_name FROM files WHERE id=?").get(id).stored_name);
  const opt=enabled=>call("/library/replicas",owner,"PUT",{enabled});
  assert.equal((await opt(true)).status,204);
  const state=db.prepare("SELECT operation FROM replica_jobs WHERE file_id=?");
  const deadline=Date.now()+12000;
  while (state.get(id)?.operation==="put" && Date.now()<deadline)
    await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(state.get(id)?.operation,"ready");
  const route="/files/"+id;
  await fs.unlink(local);
  assert.equal((await call(route+"/preview",outsider)).status,403);
  assert.equal(reads,0);
  assert.equal((await (await call(route+"/preview",owner)).json()).text,"texto privado");
  assert.equal(reads,1);
  assert.equal(await (await call(route+"/download",owner)).text(),"texto privado");
  assert.equal(reads,1);
  await fs.unlink(local);
  const valid=object;
  object=Buffer.alloc(valid.length);
  assert.equal((await call(route+"/download",owner)).status,503);
  await assert.rejects(fs.access(local));
  object=valid;
  onRead=()=>opt(false);
  assert.equal((await call(route+"/download",owner)).status,404);
  await assert.rejects(fs.access(local));
  assert.equal(reads,3);
});
