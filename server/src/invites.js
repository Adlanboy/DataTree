import { createHash, randomBytes, randomUUID } from "node:crypto";

const dayMs = 86400000;
const hashCode = (code) => createHash("sha256").update(code, "utf8").digest("hex");

export function createInviteStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS registration_invites (
    id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
    used_at TEXT, revoked_at TEXT
  )`);
  const available = db.prepare(`SELECT 1 FROM registration_invites
    WHERE key_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?`);
  const consume = db.prepare(`UPDATE registration_invites SET used_at=?
    WHERE key_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?`);

  return {
    create(days, time = Date.now()) {
      if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error("Use de 1 a 30 dias de validade.");
      const code = randomBytes(32).toString("base64url");
      const id = randomUUID();
      const expiresAt = new Date(time + days * dayMs).toISOString();
      db.prepare("INSERT INTO registration_invites(id,key_hash,created_at,expires_at) VALUES (?,?,?,?)")
        .run(id, hashCode(code), new Date(time).toISOString(), expiresAt);
      return { id, code, expiresAt };
    },
    list() {
      return db.prepare("SELECT id,created_at,expires_at,used_at,revoked_at FROM registration_invites ORDER BY created_at DESC,id").all();
    },
    revoke(id, time = new Date().toISOString()) {
      return !!db.prepare(`UPDATE registration_invites SET revoked_at=? WHERE id=? AND used_at IS NULL
        AND revoked_at IS NULL AND expires_at>?`).run(time, id, time).changes;
    },
    validate(value, time = new Date().toISOString()) {
      if (typeof value !== "string" || value.length > 70) return null;
      const code = value.trim();
      if (!/^[a-zA-Z0-9_-]{43}$/.test(code)) return null;
      const hash = hashCode(code);
      return available.get(hash, time) ? hash : null;
    },
    // Called inside the same transaction as account creation.
    claim(hash, time = new Date().toISOString()) {
      return !!consume.run(time, hash, time).changes;
    },
  };
}
