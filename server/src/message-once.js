import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream";
import { randomUUID } from "node:crypto";

const allowed = /^(image\/(jpeg|png|gif|webp|avif)|audio\/(aac|mpeg|mp4|wav|wave|x-wav|ogg|webm|flac|x-flac)|video\/(webm|mp4|quicktime))$/;
const maxPending = 100 * 1024 ** 2;
const ttl = 24 * 3600 * 1000;

// These bytes must never enter files, thumbnails, search or the library backup.
export function installOnce(app, { db, auth, uploadDir, invalid, liveEvents, changed }) {
  const directory = path.join(uploadDir, ".chat-once");
  const filePath = (name) => {
    if (!/^[a-f0-9-]{36}$/.test(name)) throw invalid("Mídia indisponível.");
    return path.join(directory, name);
  };
  db.exec(`CREATE TABLE IF NOT EXISTS chat_once (
    message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    stored_name TEXT UNIQUE, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
    expires INTEGER NOT NULL, consumed INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_chat_once_expiry ON chat_once(expires) WHERE stored_name IS NOT NULL;`);
  const pending = db.prepare(`SELECT COALESCE(SUM(o.bytes),0) AS bytes FROM chat_once o
    JOIN messages m ON m.id=o.message_id WHERE m.sender_id=? AND o.consumed IS NULL AND o.expires>?`);
  const insert = db.prepare("INSERT INTO chat_once(message_id,stored_name,mime,bytes,expires) VALUES (?,?,?,?,?)");
  const info = db.prepare("SELECT mime,consumed,expires FROM chat_once WHERE message_id=?");
  const claim = db.prepare(`UPDATE chat_once SET consumed=@time WHERE message_id=@id
    AND consumed IS NULL AND expires>@time AND stored_name IS NOT NULL
    AND EXISTS (SELECT 1 FROM messages m WHERE m.id=@id AND m.receiver_id=@me
      AND NOT EXISTS (SELECT 1 FROM chat_marks WHERE message_id=@id AND owner_id=@me AND hidden=1)
      AND NOT EXISTS (SELECT 1 FROM message_blocks b WHERE
        (b.blocker_id=@me AND b.blocked_id=m.sender_id) OR (b.blocker_id=m.sender_id AND b.blocked_id=@me)))
    RETURNING stored_name,mime,bytes`);
  const clear = db.prepare("UPDATE chat_once SET stored_name=NULL WHERE stored_name=?");
  function remove(name) {
    try {
      fs.rmSync(filePath(name), { force: true });
      clear.run(name);
    } catch { /* Access is already revoked. Retry unlink on next sweep. */ }
  }
  const stale = db.prepare(`SELECT stored_name FROM chat_once
    WHERE stored_name IS NOT NULL AND (consumed IS NOT NULL OR expires<=?) LIMIT 100`);
  function sweep() {
    if (!db.open) return clearInterval(timer);
    stale.all(Date.now()).forEach((row) => remove(row.stored_name));
  }
  const timer = setInterval(sweep, 60_000);
  timer.unref();
  sweep();

  // Called inside the same IMMEDIATE transaction as message and receipt creation.
  function store(message, file, filename) {
    if (!allowed.test(file.mime_type) || !file.size_bytes) throw invalid("Escolha uma foto, um vídeo ou um áudio compatível.");
    if (file.size_bytes > 10 * 1024 ** 2 || pending.get(file.owner_id, Date.now()).bytes + file.size_bytes > maxPending)
      throw invalid("Limite de 10 MB por mídia de uso único e 100 MB pendentes por conta.");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const name = randomUUID();
    insert.run(message.id, name, file.mime_type, file.size_bytes, Date.now() + ttl);
    const destination = filePath(name);
    fs.chmodSync(filename, 0o600);
    fs.renameSync(filename, destination);
    return destination;
  }

  function describe(message) {
    const row = info.get(message.id);
    if (!row) return message;
    return { ...message, once: {
      kind: row.mime.split("/")[0], consumed: Boolean(row.consumed), expires: row.expires,
    } };
  }

  app.post("/api/messages/once/:id/consume", auth, (req, res) => {
    res.set({
      "Cache-Control": "private, no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Accept-Ranges": "none",
    });
    const missing = () => res.status(404).json({ error: "Mídia indisponível, já aberta ou expirada." });
    const id = req.params.id;
    const me = req.user.id;
    // Single guarded write. Even a disconnected client cannot replay the request.
    const row = claim.get({ id, me, time: Date.now() });
    if (!row) return missing();
    const { sender_id: sender } = db.prepare("SELECT sender_id FROM messages WHERE id=?").get(id);
    changed(sender, me);
    for (const account of new Set([me, sender])) liveEvents.signal(account, "messages");
    let descriptor;
    try {
      descriptor = fs.openSync(filePath(row.stored_name), "r");
    } catch {
      remove(row.stored_name);
      return missing();
    }
    const input = fs.createReadStream(null, { fd: descriptor });
    remove(row.stored_name);
    res.set({ "Content-Type": row.mime, "Content-Length": String(row.bytes) });
    pipeline(input, res, (error) => { if (error && !res.destroyed) res.destroy(); });
  });
  function revoke(id) {
    const row = db.prepare("UPDATE chat_once SET consumed=? WHERE message_id=? AND consumed IS NULL RETURNING stored_name")
      .get(Date.now(), id);
    if (row?.stored_name) remove(row.stored_name);
  }
  return { store, describe, revoke, exists: (id) => !!info.get(id) };
}
