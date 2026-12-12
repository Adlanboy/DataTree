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
  assert.equal(await replicas.restore("a","f"),true);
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
