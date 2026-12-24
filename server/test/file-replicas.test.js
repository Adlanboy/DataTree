import { mediaBytes } from "../test-helpers/media.js";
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

test("a adesão em lote é atômica e a fila não duplica arquivos nem mistura titulares", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE files(id TEXT PRIMARY KEY,owner_id TEXT);
    INSERT INTO users VALUES('a'),('b');
    INSERT INTO files VALUES('other','b');
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<10000)
      INSERT INTO files SELECT 'f'||n,'a' FROM ids;`);
  const replicas = createReplicas(db, "", { scope:"local", provider:"Local" });
  t.after(() => replicas.close());
  db.exec(`CREATE TRIGGER unavailable BEFORE INSERT ON replica_jobs WHEN new.file_id='f101'
    BEGIN SELECT RAISE(ABORT,'interrupted'); END;`);
  assert.throws(() => replicas.setEnabled.immediate("a",true), /interrupted/);
  assert.equal(replicas.status("a").accepted, false);
  assert.equal(replicas.status("a").pending, 0);
  db.exec("DROP TRIGGER unavailable");
  replicas.setEnabled.immediate("a",true);
  replicas.setEnabled.immediate("a",true);
  replicas.added({id:"f1",owner_id:"a"});
  replicas.added({id:"other",owner_id:"b"});
  db.exec(`UPDATE replica_jobs SET operation='ready' WHERE file_id='f1';
    UPDATE replica_jobs SET attempts=2 WHERE file_id='f2';`);
  assert.deepEqual(replicas.status("a"), {
    enabled:true, accepted:true, provider:"Local", ready:1, pending:9999, retrying:1,
  });
  assert.equal(replicas.status("b").pending,0);
  replicas.setEnabled.immediate("a",false);
  assert.equal(replicas.status("a").retrying,0);
  replicas.setEnabled.immediate("a",true);
  assert.deepEqual(db.prepare(`SELECT operation,count(*) AS total FROM replica_jobs
    GROUP BY operation ORDER BY operation`).all(),[
    {operation:"put",total:10000}, {operation:"remove",total:10000},
  ]);
});

test("S3 local exige consentimento, verifica integridade e remove a cópia ao revogar ou excluir", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "dt-storage-"));
  let stored, auth, receivedPath, recover, requests = 0;
  const methods = [];
  const server = createServer(async (req,res) => {
    requests++;
    methods.push(req.method);
    auth = req.headers.authorization;
    receivedPath = req.url;
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      stored = Buffer.concat(chunks);
      res.end();
    } else if (req.method === "GET") {
      if (recover) return recover(req,res);
      res.end(stored);
    } else if (req.method === "DELETE") { stored = undefined; res.writeHead(204); res.end(); }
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
  const fullRequest = { method:"GET", user:{id:"a"}, headers:{} };
  const indexedFile = db.prepare("SELECT * FROM files WHERE id='f'").get();
  const priorRequests = requests;
  assert.equal(await replicas.stream(fullRequest,{},indexedFile,()=>true,{download:true}),false);
  assert.equal(requests,priorRequests);
  // Legacy replicas lack block digests and still need the final hash check.
  db.exec("DELETE FROM replica_blocks");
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

  await t.test("retoma após o último bloco verificado e descarta cópias corrompidas, interrompidas ou revogadas",async()=>{
    const block = 512 * 1024;
    const bytes = randomBytes(2 * block + 17);
    await fs.writeFile(file,bytes);
    db.prepare("INSERT INTO files VALUES('large','a','privatefile',?)").run(bytes.length);
    replicas.added({id:"large",owner_id:"a"});
    await replicas.drain();
    await fs.unlink(file);
    const ranges = [];
    let mode = "success";
    recover = (req,res) => {
      const range = req.headers.range;
      ranges.push(range);
      if (!range) {
        // Deliver a complete block and an incomplete prefix, then drop the connection.
        res.writeHead(200,{"Content-Length":bytes.length});
        res.write(bytes.subarray(0,block+513), () => res.socket?.end());
        return;
      }
      if (mode === "revoked") replicas.setEnabled("a",false);
      const from = mode === "shift" ? 0 : block;
      res.writeHead(206,{"Content-Range":`bytes ${from}-${bytes.length-1}/${bytes.length}`,
        "Content-Length":bytes.length-block});
      if (mode === "offline") {
        res.write(bytes.subarray(block,block+513), () => res.socket?.end());
        return;
      }
      const tail = Buffer.from(bytes.subarray(block));
      if (mode === "corrupt") tail[0] ^= 1;
      res.end(tail);
    };
    const resume = `bytes=${block}-${bytes.length-1}`;
    const restore = () => replicas.restore("a","large");
    assert.equal(await restore(),true);
    assert.deepEqual(ranges.splice(0),[undefined,resume]);
    assert.deepEqual(await fs.readFile(file),bytes);
    await fs.unlink(file);
    for (mode of ["shift","corrupt","offline","revoked"]) {
      if (mode === "revoked") assert.equal(await restore(),false);
      else await assert.rejects(restore());
      assert.deepEqual(ranges.splice(0),mode === "offline" ? [undefined,resume,resume] : [undefined,resume]);
      assert.deepEqual(await fs.readdir(temp),[]);
    }
    recover = undefined;
    db.exec("DELETE FROM files WHERE id='large'");
    await replicas.drain();
    await fs.writeFile(file,"test");
  });

  // A new consent must not delay cleanup or reuse old keys.
  db.exec(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<19)
    INSERT INTO files SELECT 'batch'||n,'a','privatefile',4 FROM ids;`);
  replicas.setEnabled("a",false);
  replicas.setEnabled("a",true);
  replicas.setEnabled("a",false);
  replicas.setEnabled("a",true);
  methods.length=0;
  await Promise.all([replicas.drain(),replicas.drain()]);
  assert.deepEqual(methods,Array(16).fill("DELETE"));
  await replicas.drain();
  assert.deepEqual(methods.slice(16),[...Array(3).fill("DELETE"),...Array(13).fill("PUT")]);
  assert.equal(replicas.status("a").ready,13);
  await replicas.drain();
  assert.equal(replicas.status("a").ready,19);
  assert.equal(replicas.status("a").pending,0);
});

test("prévia e download recuperam só para o titular e respeitam revogação em curso",async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"dt-api-replica-"));
  const uploads=path.join(root,"files");
  let object, reads=0, onRead, requestedRange, ignoreRange=false, sendRange;
  const storage=createServer(async(req,res)=>{
    if(req.method==="PUT") {
      const parts=[];
      for await(const part of req) parts.push(part);
      object=Buffer.concat(parts);
    } else if(req.method==="GET"){
      reads++;
      await onRead?.();
      requestedRange=req.headers.range;
      if (requestedRange && !ignoreRange) {
        const [start,end]=requestedRange.slice(6).split("-").map(Number);
        res.writeHead(206,{"Content-Range":`bytes ${start}-${end}/${object.length}`,"Content-Length":end-start+1});
        if (sendRange) return sendRange(res,object.subarray(start,end+1));
        return res.end(object.subarray(start,end+1));
      }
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
    DATATREE_S3_STREAM_DOWNLOADS:"1",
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
  const register=async (username,password=randomBytes(24).toString("hex"))=>(await call("/auth/register",null,"POST",{
    username,name:username,email:username+"@example.org",password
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
  // A pre-index replica continues through the whole-file recovery path.
  db.prepare("DELETE FROM replica_blocks WHERE object_id IN (SELECT object_id FROM replica_jobs WHERE file_id=?)").run(id);
  assert.equal(await (await call(route+"/download",owner)).text(),"texto privado");
  assert.equal(await fs.readFile(local,"utf8"),"texto privado");
  await fs.unlink(local);
  const valid=object;
  object=Buffer.alloc(valid.length);
  assert.equal((await call(route+"/download",owner)).status,503);
  await assert.rejects(fs.access(local));
  object=valid;
  onRead=()=>opt(false);
  assert.equal((await call(route+"/download",owner)).status,404);
  await assert.rejects(fs.access(local));
  assert.equal(reads,4);
  await t.test("áudio sem original local usa intervalos autenticados da réplica e revalida o consentimento",async t=>{
    onRead=null;
    const artistPassword=randomBytes(24).toString("hex");
    const artist=await register("audio-replica",artistPassword);
    const block=512*1024;
    const wave=Buffer.concat([mediaBytes["audio/wav"],randomBytes(block*2)]);
    wave.writeUInt32LE(wave.length-8,4);
    wave.writeUInt32LE(wave.length-44,40);
    const audio=new FormData();
    audio.append("file",new Blob([wave],{type:"audio/wav"}),"curto.wav");
    const uploaded=await call("/files/upload",artist,"POST",audio);
    assert.equal(uploaded.status,201);
    const file=await uploaded.json();
    const optIn=enabled=>call("/library/replicas",artist,"PUT",{enabled});
    assert.equal((await optIn(true)).status,204);
    const limit=Date.now()+12000;
    while (state.get(file.id)?.operation==="put" && Date.now()<limit)
      await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(state.get(file.id)?.operation,"ready");
    const source=path.join(uploads,db.prepare("SELECT stored_name FROM files WHERE id=?").get(file.id).stored_name);
    await fs.unlink(source);
    const pathToStream="/files/"+file.id+"/stream";
    const download=(token,range,method="GET")=>fetch("http://127.0.0.1:"+api.address().port+"/api/files/"+file.id+"/download",{
      method,signal:AbortSignal.timeout(15000),headers:{authorization:"Bearer "+token,...(range?{range}:{})},
    });
    await t.test("HEAD e retomada autenticada não gravam o objeto inteiro nem expõem bytes sem validação",async()=>{
      const initial=reads;
      assert.equal((await download(outsider.token,"bytes=0-5")).status,403);
      const metadata=await download(artist.token,null,"HEAD");
      assert.equal(metadata.status,200);
      assert.equal(metadata.headers.get("content-length"),String(wave.length));
      assert.match(metadata.headers.get("content-disposition"),/attachment.*curto.wav/);
      assert.equal((await download(artist.token,"bytes=0-4,6-8")).status,416);
      assert.equal(reads,initial);
      const range=await download(artist.token,`bytes=${block+1}-${block+4}`);
      assert.equal(range.status,206);
      assert.equal(range.headers.get("content-type"),"application/octet-stream");
      assert.equal(range.headers.get("x-content-type-options"),"nosniff");
      assert.match(range.headers.get("cache-control"),/no-store/);
      assert.equal(range.headers.get("content-range"),`bytes ${block+1}-${block+4}/${wave.length}`);
      assert.deepEqual(Buffer.from(await range.arrayBuffer()),wave.subarray(block+1,block+5));
      assert.equal(requestedRange,`bytes=${block}-${2*block-1}`);
      object[block+30]^=1;
      const corrupt=await download(artist.token,`bytes=${block+1}-${block+4}`);
      assert.equal(corrupt.status,503);
      assert.equal((await corrupt.arrayBuffer()).byteLength,0);
      object[block+30]^=1;
      await assert.rejects(fs.access(source));
    });
    await t.test("download integral usa blocos autenticados sem restaurar e fecha o fluxo ao revogar a sessão",async()=>{
      const initial=reads;
      assert.equal((await download(outsider.token)).status,403);
      assert.equal(reads,initial);
      const full=await download(artist.token);
      assert.equal(full.status,200);
      assert.equal(full.headers.get("content-length"),String(wave.length));
      assert.equal(full.headers.get("content-range"),null);
      assert.equal(full.headers.get("content-encoding"),null);
      assert.match(full.headers.get("content-disposition"),/attachment.*curto.wav/);
      assert.match(full.headers.get("cache-control"),/no-store/);
      assert.deepEqual(Buffer.from(await full.arrayBuffer()),wave);
      assert.equal(requestedRange,`bytes=0-${wave.length-1}`);
      await assert.rejects(fs.access(source));

      const login=await call("/auth/login",null,"POST",{email:"audio-replica@example.org",password:artistPassword});
      const {token}=await login.json();
      const sessionId=JSON.parse(Buffer.from(token.split(".")[1],"base64url")).jti;
      // Stop the local provider after the first block until the client has
      // consumed it. Revoking the session must prevent every subsequent byte.
      const gate=Promise.withResolvers();
      sendRange=async(res,bytes)=>{
        res.write(bytes.subarray(0,block));
        await gate.promise;
        res.end(bytes.subarray(block));
      };
      try {
        const response=await download(token);
        assert.equal(response.status,200);
        const reader=response.body.getReader();
        let received=0;
        while (received<block) {
          const {value,done}=await reader.read();
          assert.equal(done,false);
          assert.deepEqual(Buffer.from(value),wave.subarray(received,received+value.length));
          received+=value.length;
        }
        assert.equal(received,block);
        assert.equal(db.prepare("UPDATE sessions SET revoked_at=? WHERE id=?").run(Date.now(),sessionId).changes,1);
        gate.resolve();
        await assert.rejects(reader.read());
        assert.equal((await download(token)).status,401);
        await assert.rejects(fs.access(source));
      } finally {
        gate.resolve();
        sendRange=null;
      }
    });
    const ticket=await call(pathToStream,artist,"POST");
    const cookie=ticket.headers.get("set-cookie").split(";")[0];
    const url=ticket.url;
    const get=(range,method="GET")=>fetch(url,{headers:{cookie,...(range && {range})},method});
    const before=reads;
    assert.equal((await fetch(url)).status,404);
    assert.equal((await call(pathToStream,outsider,"POST")).status,404);
    assert.equal((await get("bytes=0-99","HEAD")).status,206);
    assert.equal((await get("bytes=2000000-")).status,416);
    assert.equal((await get("bytes=0-1,5-6")).status,416);
    assert.equal(reads,before);
    const section=await get(`bytes=${block-3}-${block+2}`);
    assert.equal(section.status,206);
    assert.equal(section.headers.get("content-range"),`bytes ${block-3}-${block+2}/${wave.length}`);
    assert.equal(section.headers.get("content-length"),"6");
    assert.match(section.headers.get("cache-control"),/no-store/);
    assert.deepEqual(Buffer.from(await section.arrayBuffer()),wave.subarray(block-3,block+3));
    assert.equal(requestedRange,`bytes=0-${block*2-1}`);
    assert.deepEqual(Buffer.from(await (await get("bytes=-3")).arrayBuffer()),wave.subarray(-3));
    assert.equal(requestedRange,`bytes=${block*2}-${wave.length-1}`);
    assert.deepEqual(Buffer.from(await (await get()).arrayBuffer()),wave);
    await assert.rejects(fs.access(source));
    ignoreRange=true;
    assert.equal((await get("bytes=0-9")).status,503);
    ignoreRange=false;
    object[500]^=1;
    const corrupt=await get("bytes=0-9");
    assert.equal(corrupt.status,503);
    assert.equal((await corrupt.arrayBuffer()).byteLength,0);
    object[500]^=1;
    const access=await call("/auth/login",null,"POST",{email:"audio-replica@example.org",password:artistPassword});
    const second=await access.json();
    const another=await call(pathToStream,second,"POST");
    const otherCookie=another.headers.get("set-cookie").split(";")[0];
    const session=JSON.parse(Buffer.from(second.token.split(".")[1],"base64url")).jti;
    onRead=()=>db.prepare("UPDATE sessions SET revoked_at=? WHERE id=?").run(Date.now(),session);
    const revoked=await fetch(url,{headers:{cookie:otherCookie,range:"bytes=0-9"}});
    assert.equal(revoked.status,503);
    assert.equal((await revoked.arrayBuffer()).byteLength,0);
    const forbidden=await download(second.token,"bytes=0-9");
    assert.equal(forbidden.status,401);
    const login=await call("/auth/login",null,"POST",{email:"audio-replica@example.org",password:artistPassword});
    const {token}=await login.json();
    const transferSession=JSON.parse(Buffer.from(token.split(".")[1],"base64url")).jti;
    onRead=()=>db.prepare("UPDATE sessions SET revoked_at=? WHERE id=?").run(Date.now(),transferSession);
    const cancelled=await download(token,"bytes=0-9");
    assert.equal(cancelled.status,503);
    assert.equal((await cancelled.arrayBuffer()).byteLength,0);
    onRead=()=>optIn(false);
    assert.equal((await get("bytes=0-9")).status,503);
    assert.equal((await get("bytes=0-9")).status,404);
    await assert.rejects(fs.access(source));
  });
});
