import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const durationHours = new Set([1, 24, 168]);
const digest = (token) => createHash("sha256").update(token, "utf8").digest("hex");

export function installFileShares(app, { db, auth, invalid, now, uploadDir, restriction }) {
  db.exec(`CREATE TABLE IF NOT EXISTS file_share_links (
    file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS file_share_hide_file AFTER UPDATE OF visibility ON files
    WHEN new.visibility<>'public' BEGIN DELETE FROM file_share_links WHERE file_id=new.id; END;
  CREATE TRIGGER IF NOT EXISTS file_share_hide_profile AFTER UPDATE OF public_profile ON users
    WHEN new.public_profile=0 BEGIN
      DELETE FROM file_share_links WHERE file_id IN (SELECT id FROM files WHERE owner_id=new.id);
    END;`);
  const active = db.prepare("SELECT expires_at FROM file_share_links WHERE file_id=? AND expires_at>?");
  const owned = db.prepare("SELECT id,visibility FROM files WHERE id=? AND owner_id=?");
  const publicFile = db.prepare(`SELECT f.stored_name,f.original_name,u.banned_at,u.suspended_until
    FROM file_share_links l JOIN files f ON f.id=l.file_id JOIN users u ON u.id=f.owner_id
    WHERE l.token_hash=? AND l.expires_at>? AND f.visibility='public' AND u.public_profile=1`);
  const ownerHeaders = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  const missing = (res) => res.status(404).json({ error: "Arquivo não encontrado." });

  app.get("/api/files/:id/share", auth, ownerHeaders, (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    const row = active.get(file.id, now());
    res.json({ active: !!row, expiresAt: row?.expires_at ?? null });
  });
  app.post("/api/files/:id/share", auth, ownerHeaders, (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    if (file.visibility !== "public" || !req.account.public_profile)
      return res.status(409).json({ error: "Somente arquivos públicos de perfis públicos podem ter link externo." });
    const { hours, replace } = req.body || {};
    if (!durationHours.has(hours) || (replace !== undefined && typeof replace !== "boolean"))
      throw invalid("Escolha um prazo de 1 hora, 24 horas ou 7 dias.");
    if (active.get(file.id, now()) && replace !== true)
      return res.status(409).json({ error: "Já existe um link ativo. Atualize a janela antes de substituir." });
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + hours * 3600000).toISOString();
    db.prepare(`INSERT INTO file_share_links(file_id,token_hash,expires_at) VALUES (?,?,?)
      ON CONFLICT(file_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`)
      .run(file.id, digest(token), expiresAt);
    res.status(201).json({ path: `/api/shared-files/${token}`, expiresAt });
  });
  app.delete("/api/files/:id/share", auth, ownerHeaders, (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    db.prepare("DELETE FROM file_share_links WHERE file_id=?").run(file.id);
    res.status(204).end();
  });

  app.get("/api/shared-files/:token", (req, res) => {
    res.set({
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, noarchive",
    });
    const notAvailable = () =>
      res.status(404).type("text/plain").send("Link indisponível ou expirado. Peça um novo link a quem compartilhou.");
    const token = req.params.token;
    if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) return notAvailable();
    const file = publicFile.get(digest(token), now());
    if (!file || restriction(file)) return notAvailable();
    const absolute = path.join(uploadDir, file.stored_name);
    if (!fs.existsSync(absolute)) return notAvailable();
    res.type("application/octet-stream").download(absolute, file.original_name);
  });
}
