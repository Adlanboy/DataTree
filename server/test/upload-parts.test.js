import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { once } from "node:events";
import { randomBytes } from "node:crypto";

const MiB = 1024 ** 2;
const key = () => randomBytes(16).toString("hex");
test("envio em partes autoriza cada pedido, retoma e confirma uma única gravação", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"dt-parts-"));
  const uploads = path.join(root,"uploads");
  Object.assign(process.env, {DATA_DIR:path.join(root,"data"), UPLOAD_DIR:uploads,
    DATATREE_USE_LOCAL_ENV:"false",SEED_DEMO:"false",DATATREE_S3_ENABLED:"0",REDIS_URL:""});
  const { app, db, closeEvents } = await import("../src/server.js");
  const server = app.listen(0,"127.0.0.1");
  t.after(() => { closeEvents(); server.close(); db.close(); fs.rmSync(root,{recursive:true,force:true}); });
  await once(server,"listening");
  function call(url,token,method="POST",body={}) {
    const binary = Buffer.isBuffer(body);
    return fetch("http://127.0.0.1:" + server.address().port + "/api" + url,{
      method, headers:{"Content-Type":binary ? "application/octet-stream":"application/json",
        ...(token && {Authorization:"Bearer " + token})},
      body:binary ? body : JSON.stringify(body),
    });
  }
  const register = async username => (await (await call("/auth/register",null,"POST",{
    username,email:username+"@example.test",name:username,password:"Regression-123!"})).json()).token;
  const a = await register("remetente"), b = await register("outrapessoa");
  assert(a && b);
  const id = key();
  const start = "/upload-parts/" + id, finish = "/files/upload/" + id + "/finish";
  const file = {name:"resumo.txt",type:"text/plain",size:MiB + 5};
  const part = Buffer.alloc(MiB,"a");
  const put = (token,offset,content) => call(start + "/" + offset,token,"PUT",content);
  const staged = () => fs.readdirSync(path.join(uploads,".incoming")).length;
  assert.equal((await call(start,null,"POST",file)).status,401);
  assert.equal((await call(start,a,"POST",{...file,size:50*MiB+1})).status,400);
  assert.equal((await call(start,a,"POST",{...file,name:"../x"})).status,400);
  assert.deepEqual(await (await call(start,a,"POST",file)).json(),{offset:0});
  assert.equal((await put(b,0,part)).status,404);
  assert.equal((await put(a,5,part)).status,409);
  assert.equal((await put(a,0,part.subarray(1))).status,400);
  const racing = await Promise.all([put(a,0,part),put(a,0,part)]);
  assert.deepEqual(racing.map(r => r.status).sort(),[200,409]);
  assert.equal(db.prepare("SELECT count(*) n FROM files").get().n,0);
  assert.equal((await call(finish,a)).status,409);
  assert.equal((await call(start,a,"POST",{...file,name:"outro.txt"})).status,409);
  assert.deepEqual(await (await call(start,a,"POST",file)).json(),{offset:MiB});
  assert.equal((await put(a,MiB,Buffer.from("final"))).status,200);
  assert.equal((await call(finish,b)).status,404);
  const response = await call(finish,a,"POST",{folder:"Aulas"});
  assert.equal(response.status,201);
  const saved = await response.json();
  assert.equal(saved.folder,"Aulas");
  assert.equal(saved.visibility,"private");
  assert.equal(staged(),0);
  assert.deepEqual(await (await call(start,a,"POST",file)).json(),{done:true});
  const [row] = db.prepare("SELECT * FROM files").all();
  assert.deepEqual(fs.readFileSync(path.join(uploads,row.stored_name)),Buffer.concat([part,Buffer.from("final")]));
  const other = "/upload-parts/" + key();
  db.prepare("UPDATE files SET size_bytes=?").run(1024**3 - file.size);
  assert.equal((await call(other,a,"POST",file)).status,201);
  assert.equal((await call("/upload-parts/"+key(),a,"POST",file)).status,400);
  assert.equal((await call(other,b,"DELETE")).status,404);
  assert.equal((await call(other,a,"DELETE")).status,204);
  assert.equal(staged(),0);
  const bad = key();
  assert.equal((await call("/upload-parts/"+bad,a,"POST",{...file,size:4})).status,201);
  assert.equal((await call("/upload-parts/"+bad+"/0",a,"PUT",Buffer.from("MZ!!"))).status,200);
  assert.equal((await call("/files/upload/"+bad+"/finish",a)).status,400);
  assert.equal(staged(),0);
  assert.equal(db.prepare("SELECT count(*) n FROM files").get().n,1);
});
