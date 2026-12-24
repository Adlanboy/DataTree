import { limiter } from "./security/transport.js";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { once } from "node:events";

const blockSize = 512 * 1024;
const digest = bytes => createHash("sha256").update(bytes).digest();

// Socket and filesystem chunk boundaries need not match the digest boundaries.
async function* blocks(source, length) {
  let remaining = length;
  let buffer = Buffer.allocUnsafe(Math.min(blockSize, remaining));
  let offset = 0;
  for await (const bytes of source) {
    if (bytes.length > remaining) throw Error("Tamanho inesperado.");
    for (let start = 0; start < bytes.length;) {
      const copied = bytes.copy(buffer, offset, start, start + Math.min(buffer.length-offset, bytes.length-start));
      offset += copied;
      start += copied;
      remaining -= copied;
      if (offset === buffer.length) {
        yield buffer;
        offset = 0;
        buffer = Buffer.allocUnsafe(Math.min(blockSize, remaining));
      }
    }
  }
  if (remaining) throw Object.assign(Error("Cópia incompleta."), { code: "ERR_STREAM_PREMATURE_CLOSE" });
}

export async function replicaDigests(source, size) {
  const hash = createHash("sha256");
  const checks = [];
  for await (const block of blocks(createReadStream(source), size)) {
    hash.update(block);
    checks.push(digest(block));
  }
  return { hash: hash.digest("hex"), checks: Buffer.concat(checks) };
}

const interrupted = new Set(["ECONNRESET", "ETIMEDOUT", "ERR_STREAM_PREMATURE_CLOSE"]);

// Keep the first GET compatible with stores that only support full downloads.
// Resume from verified block boundaries, never appending a partial block twice.
export async function* restoreChunks(job, size, valid, send) {
  const checks = job.sha256_512k;
  if (checks && checks.length !== Math.ceil(size / blockSize) * 32)
    throw Error("Índice de integridade inválido.");
  let offset = 0;
  for (let attempt = 0; valid(); attempt++) {
    let body;
    try {
      const params = offset ? { Range: `bytes=${offset}-${size-1}` } : {};
      const result = await send(job, "GetObjectCommand", params);
      body = result.Body;
      if (result.ContentLength !== size-offset) throw Error("Tamanho incorreto.");
      if (offset && result.ContentRange !== `bytes ${offset}-${size-1}/${size}`)
        throw Error("Intervalo divergente.");
      if (!valid()) return;
      for await (const block of blocks(body, size-offset)) {
        if (!valid()) return;
        const index = offset / blockSize * 32;
        if (checks && !digest(block).equals(checks.subarray(index, index+32)))
          throw Error("Conteúdo divergente.");
        yield block;
        offset += block.length;
      }
      return;
    } catch (error) {
      if (!valid()) return;
      if (!checks || !offset || offset >= size || attempt >= 2 || !interrupted.has(error.code))
        throw error;
    } finally {
      body?.destroy();
    }
  }
}

export function createReplicaStream(db, config, enabled, send) {
  db.exec(`CREATE TABLE IF NOT EXISTS replica_blocks (
    object_id TEXT PRIMARY KEY REFERENCES replica_jobs(object_id) ON DELETE CASCADE,
    sha256_512k BLOB NOT NULL
  )`);
  const lookup = db.prepare(`SELECT j.object_id, b.sha256_512k FROM replica_jobs j
    JOIN replica_blocks b USING(object_id)
    WHERE j.file_id=? AND j.owner_id=? AND j.scope=? AND j.operation='ready'`);
  const active = db.prepare("SELECT 1 FROM replica_jobs WHERE object_id=? AND operation='ready'");
  const budget = limiter(120, 60_000, req => req.user.id);
  let streams = 0;
  return async function stream(req, res, file, authorized, {download=false}={}) {
    // A complete attachment still restores the original by default. Only
    // metadata probes, resume requests and media streams bypass that policy.
    if (download && req.method !== "HEAD" && !req.headers.range && !config?.streamDownloads) return false;
    const owner = req.user.id;
    if (owner !== file.owner_id || !enabled(owner)) return false;
    const job = lookup.get(file.id, owner, config.scope);
    const size = file.size_bytes;
    if (!job || !size || job.sha256_512k.length !== Math.ceil(size/blockSize)*32) return false;
    const valid = () => db.open && enabled(owner) && active.get(job.object_id) && authorized();
    const range = req.headers.range && !req.headers["if-range"] ? req.range(size) : null;
    if (range !== null && (range.type !== "bytes" || range.length !== 1)) {
      res.status(416).set("Content-Range", "bytes */"+size).end();
      return true;
    }
    const { start, end } = range ? range[0] : { start:0, end:size-1 };
    const first = Math.floor(start/blockSize)*blockSize;
    const last = Math.min(size, Math.ceil((end+1)/blockSize)*blockSize)-1;
    const headers = () => {
      if (download) {
        // Keep Content-Length and byte offsets stable for resumable clients.
        res.set("Cache-Control","private, no-store, no-transform");
        res.attachment(file.original_name).type("application/octet-stream");
      }
      else res.type(file.mime_type);
      res.set({"Accept-Ranges":"bytes","Content-Length":String(end-start+1)});
      if (range) res.status(206).set("Content-Range",`bytes ${start}-${end}/${size}`);
    };
    if (!valid()) return false;
    if (req.method === "HEAD") { headers(); res.end(); return true; }
    if (budget(req,res,() => true) !== true) return true;
    if (streams >= 4) { res.status(503).set("Retry-After","5").end(); return true; }
    const cancel = new AbortController();
    const stop = () => cancel.abort();
    res.once("close", stop);
    streams++;
    let body;
    try {
      const result = await send(job,"GetObjectCommand",{Range:`bytes=${first}-${last}`},cancel.signal);
      body = result.Body;
      if (result.ContentRange !== `bytes ${first}-${last}/${size}` || result.ContentLength !== last-first+1)
        throw Error("Intervalo divergente.");
      let pos = first;
      for await (const block of blocks(body, last-first+1)) {
        const index = pos/blockSize*32;
        if (!valid() || !digest(block).equals(job.sha256_512k.subarray(index,index+32)))
          throw Error("Trecho indisponível.");
        if (pos === first) headers();
        const slice = block.subarray(Math.max(0,start-pos),end-pos+1);
        if (!res.write(slice)) await once(res,"drain",{signal:cancel.signal});
        pos += block.length;
      }
      res.end();
    } catch {
      if (!res.destroyed) {
        if (res.headersSent) res.destroy();
        else res.status(503).set("Retry-After","30").end();
      }
    } finally {
      streams--;
      res.off("close", stop);
      body?.destroy();
    }
    return true;
  };
}
