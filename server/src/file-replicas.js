import { createReplicaStream, replicaDigests } from "./replica-stream.js";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { sha256File } from "./upload-safety.js";

// A replica is private storage, never a URL sent to a browser. To change
// providers, revoke old replicas first and collect fresh user consent.
export function replicaConfig(env = process.env) {
  if (env.DATATREE_S3_ENABLED !== "1") return null;
  const endpoint = env.DATATREE_S3_ENDPOINT ? new URL(env.DATATREE_S3_ENDPOINT) : null;
  if (endpoint && (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && env.NODE_ENV !== "production"
        && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)))))
    throw new Error("O endpoint S3 requer HTTPS ou endereço local em desenvolvimento.");
  const region = env.DATATREE_S3_REGION;
  const bucket = env.DATATREE_S3_BUCKET;
  const accessKeyId = env.DATATREE_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.DATATREE_S3_SECRET_ACCESS_KEY;
  const provider = env.DATATREE_S3_PROVIDER?.trim();
  if (!bucket || !region || !provider || !accessKeyId || !secretAccessKey)
    throw new Error("Configuração incompleta de réplicas S3.");
  const client = {
    region, endpoint: endpoint?.href, forcePathStyle: Boolean(endpoint), maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey, sessionToken: env.DATATREE_S3_SESSION_TOKEN || undefined },
    requestChecksumCalculation: "WHEN_REQUIRED",
  };
  const scope = createHash("sha256").update(JSON.stringify([client.endpoint,region,bucket,provider])).digest("hex");
  return { provider, scope, bucket, client };
}

export function createReplicas(db, uploadDir, config = replicaConfig()) {
  db.exec(`CREATE TABLE IF NOT EXISTS replica_preferences (
    owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, scope TEXT NOT NULL, accepted_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS replica_jobs (
    object_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, file_id TEXT NOT NULL, scope TEXT NOT NULL,
    operation TEXT NOT NULL CHECK(operation IN ('put','ready','remove')),
    sha256 TEXT, attempts INTEGER NOT NULL DEFAULT 0, try_after INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_replica_owner ON replica_jobs(owner_id,file_id);
  CREATE INDEX IF NOT EXISTS idx_replica_actions ON replica_jobs(scope,operation,try_after);
  CREATE TRIGGER IF NOT EXISTS replica_file_deleted AFTER DELETE ON files
    BEGIN UPDATE replica_jobs SET operation='remove',try_after=0,attempts=0 WHERE file_id=old.id; END;
  CREATE TRIGGER IF NOT EXISTS replica_revoked AFTER DELETE ON replica_preferences
    BEGIN UPDATE replica_jobs SET operation='remove',try_after=0,attempts=0 WHERE owner_id=old.owner_id; END;`);

  const optedIn = db.prepare("SELECT scope FROM replica_preferences WHERE owner_id=?");
  const createJob = db.prepare(`INSERT INTO replica_jobs(object_id,owner_id,file_id,scope,operation)
    VALUES(?,?,?,?,'put')`);
  const enabled = (owner) => !!config && optedIn.get(owner)?.scope === config.scope;
  function added(file) {
    if (enabled(file.owner_id)) createJob.run(randomUUID(),file.owner_id,file.id,config.scope);
  }
  const setEnabled = db.transaction((owner, value) => {
    if (!value) {
      db.prepare("DELETE FROM replica_preferences WHERE owner_id=?").run(owner);
      return;
    }
    if (enabled(owner)) return;
    if (!config || optedIn.get(owner)) throw new Error("Destinos de réplica incompatíveis.");
    db.prepare("INSERT INTO replica_preferences VALUES (?,?,?)").run(owner,config.scope,new Date().toISOString());
    for (const file of db.prepare("SELECT owner_id,id FROM files WHERE owner_id=?").all(owner)) added(file);
  });
  function status(owner) {
    if (!config && !optedIn.get(owner)) return null;
    const rows = db.prepare("SELECT operation,attempts FROM replica_jobs WHERE owner_id=?").all(owner);
    return {
      provider: config?.provider, enabled: enabled(owner), accepted: !!optedIn.get(owner),
      ready: rows.filter((row) => row.operation === "ready").length,
      pending: rows.filter((row) => row.operation !== "ready").length,
      retrying: rows.filter((row) => row.attempts > 0).length,
    };
  }

  let client, busy = false, timer;
  async function send(job, command, params, signal) {
    const sdk = await import("@aws-sdk/client-s3");
    client ||= new sdk.S3Client(config.client);
    const timeout = AbortSignal.timeout(60_000);
    return client.send(new sdk[command]({
      Bucket: config.bucket, Key: "datatree/" + job.object_id, ...params,
    }), { abortSignal: signal ? AbortSignal.any([signal,timeout]) : timeout });
  }
  const stream = createReplicaStream(db,config,enabled,send);
  const complete = db.transaction((id,hash,checks) => {
    const saved = db.prepare("UPDATE replica_jobs SET operation='ready',sha256=?,attempts=0 WHERE object_id=? AND operation='put'").run(hash,id);
    if (saved.changes) db.prepare("INSERT INTO replica_blocks VALUES(?,?)").run(id,checks);
  });
  const fileFor = db.prepare("SELECT * FROM files WHERE id=? AND owner_id=?");
  const jobFor = db.prepare("SELECT operation FROM replica_jobs WHERE object_id=?");
  async function drain() {
    if (busy || !config || !db.open) return;
    const job = db.prepare(`SELECT * FROM replica_jobs WHERE scope=? AND operation<>'ready' AND try_after<=?
      ORDER BY operation DESC,try_after,rowid LIMIT 1`).get(config.scope, Date.now());
    if (!job) return;
    busy = true;
    try {
      if (job.operation === "remove") {
        await send(job,"DeleteObjectCommand",{});
        if (db.open) db.prepare("DELETE FROM replica_jobs WHERE object_id=?").run(job.object_id);
      } else {
        const file = fileFor.get(job.file_id, job.owner_id);
        if (!file || path.basename(file.stored_name) !== file.stored_name || !enabled(job.owner_id)) {
          db.prepare("UPDATE replica_jobs SET operation='remove' WHERE object_id=?").run(job.object_id);
          return;
        }
        const input = path.join(uploadDir, file.stored_name);
        const {hash,checks} = await replicaDigests(input,file.size_bytes);
        if (!db.open || jobFor.get(job.object_id)?.operation !== "put") return;
        const body = createReadStream(input);
        try {
          await send(job,"PutObjectCommand",{
            Body: body, ContentType: "application/octet-stream", ContentLength: file.size_bytes,
            ChecksumSHA256: Buffer.from(hash,"hex").toString("base64"),
          });
        } finally { body.destroy(); }
        if (db.open) complete(job.object_id,hash,checks);
      }
    } catch {
      const delay = Math.min(3_600_000, 5000 * 2 ** Math.min(job.attempts,10));
      if (db.open) db.prepare(`UPDATE replica_jobs SET attempts=attempts+1,try_after=?
        WHERE object_id=? AND operation=?`).run(Date.now() + delay,job.object_id,job.operation);
    } finally { busy = false; }
  }
  function start() {
    if (!config || timer) return;
    timer = setInterval(() => {
      if (!db.open) { clearInterval(timer); client?.destroy(); return; }
      void drain().catch(() => {});
    }, 2000);
    timer.unref();
  }
  const restoring = new Map();
  async function restore(owner,fileId) {
    const key=JSON.stringify([owner,fileId]);
    if (restoring.has(key)) return restoring.get(key);
    if (restoring.size>=4) throw new Error("Ocupado. Tente novamente em instantes.");
    const task=restoreOne(owner,fileId);
    restoring.set(key,task);
    try { return await task; }
    finally { restoring.delete(key); }
  }
  async function restoreOne(owner, fileId) {
    if (!enabled(owner)) return false;
    const job = db.prepare(`SELECT * FROM replica_jobs WHERE scope=? AND owner_id=? AND file_id=?
      AND operation='ready'`).get(config.scope,owner,fileId);
    const file = fileFor.get(fileId,owner);
    if (!file || !job || path.basename(file.stored_name) !== file.stored_name) return false;
    const local = path.join(uploadDir,file.stored_name);
    try { await fs.access(local); return false; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    const temporary = local + ".restore-" + randomUUID();
    const { Body, ContentLength } = await send(job,"GetObjectCommand",{});
    try {
      if (ContentLength !== file.size_bytes) throw new Error("Tamanho incorreto.");
      await pipeline(Body, createWriteStream(temporary,{flags:"wx", mode:0o600}));
      if (await sha256File(temporary) !== job.sha256) throw new Error("Conteúdo divergente.");
      if (!db.open || !enabled(owner) || jobFor.get(job.object_id)?.operation !== "ready"
        || fileFor.get(fileId,owner)?.stored_name!==file.stored_name) return false;
      // A hard link never replaces an existing local original.
      await fs.link(temporary,local);
      return true;
    } finally { Body.destroy(); await fs.rm(temporary,{force:true}); }
  }
  return { status, added, setEnabled, restore, stream, drain, start, close: () => { clearInterval(timer); client?.destroy(); } };
}
