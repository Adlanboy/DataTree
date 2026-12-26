import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import express from "express";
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
  if (!db.prepare("PRAGMA table_info(file_share_links)").all().some((col) => col.name === "password_hash"))
    db.exec("ALTER TABLE file_share_links ADD COLUMN password_hash TEXT");
  const attempts = new Map();
  const active = db.prepare("SELECT expires_at FROM file_share_links WHERE file_id=? AND expires_at>?");
  const owned = db.prepare("SELECT id,visibility FROM files WHERE id=? AND owner_id=?");
  const publicFile = db.prepare(`SELECT l.password_hash,f.stored_name,f.original_name,u.banned_at,u.suspended_until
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
  app.post("/api/files/:id/share", auth, ownerHeaders, async (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    if (file.visibility !== "public" || !req.account.public_profile)
      return res.status(409).json({ error: "Somente arquivos públicos de perfis públicos podem ter link externo." });
    const { hours, replace, password = "" } = req.body || {};
    if (typeof password !== "string" || (password && (password.length < 10 || Buffer.byteLength(password) > 72)))
      throw invalid("Use uma senha de pelo menos 10 caracteres e no máximo 72 bytes.");
    if (!durationHours.has(hours) || (replace !== undefined && typeof replace !== "boolean"))
      throw invalid("Escolha um prazo de 1 hora, 24 horas ou 7 dias.");
    const hash = password ? await bcrypt.hash(password, 10) : null;
    if (owned.get(req.params.id, req.user.id)?.visibility !== "public" ||
        !db.prepare("SELECT public_profile FROM users WHERE id=?").get(req.user.id)?.public_profile) return missing(res);
    if (active.get(file.id, now()) && replace !== true)
      return res.status(409).json({ error: "Já existe um link ativo. Atualize a janela antes de substituir." });
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + hours * 3600000).toISOString();
    db.prepare(`INSERT INTO file_share_links(file_id,token_hash,expires_at,password_hash) VALUES (?,?,?,?)
      ON CONFLICT(file_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,password_hash=excluded.password_hash`)
      .run(file.id, digest(token), expiresAt, hash);
    res.status(201).json({ path: `/api/shared-files/${token}`, expiresAt });
  });
  app.delete("/api/files/:id/share", auth, ownerHeaders, (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    db.prepare("DELETE FROM file_share_links WHERE file_id=?").run(file.id);
    res.status(204).end();
  });

  app.get("/api/shared-files/:token", access);
  app.post("/api/shared-files/:token", express.urlencoded({ extended: false, limit: "1kb" }), access);
  async function access(req, res) {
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
    if (file.password_hash) {
      if (req.method !== "POST") {
        return res.set("Content-Security-Policy", "default-src 'none'; form-action 'self'; frame-ancestors 'none'").type("html")
          .send('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DataTree</title><h1>DataTree</h1><form method="post"><label>Senha do link <input type="password" name="password" required></label><button>Baixar arquivo</button></form></html>');
      }
      const key = digest(token);
      for (const [hash,item] of attempts) if (item.until < Date.now()) attempts.delete(hash);
      const state = attempts.get(key) || { count: 0, until: Date.now() + 60000 };
      if (state.count >= 5 || attempts.size >= 2048) return res.status(429).type("text").send("Aguarde um minuto.");
      state.count++;
      attempts.set(key,state);
      const password = req.body?.password;
      if (typeof password !== "string" || Buffer.byteLength(password) > 72 || !(await bcrypt.compare(password, file.password_hash)))
        return res.status(403).type("text").send("Senha inválida. Volte para tentar novamente.");
      const latest = publicFile.get(key,now());
      if (!latest || restriction(latest)) return notAvailable();
      attempts.delete(key);
    }
    const absolute = path.join(uploadDir, file.stored_name);
    if (!fs.existsSync(absolute)) return notAvailable();
    res.type("application/octet-stream").download(absolute, file.original_name);
 }
}
