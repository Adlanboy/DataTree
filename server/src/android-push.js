import { createHash } from "node:crypto";
import { vault } from "./security/vault.js";
import { readFileSync } from "node:fs";
import { JWT } from "google-auth-library";
import { restriction } from "./moderation.js";

function configuredSender() {
  if (!process.env.DATATREE_FCM_CREDENTIALS) return null;
  try {
    const config = JSON.parse(readFileSync(process.env.DATATREE_FCM_CREDENTIALS, "utf8"));
    const { project_id: project, client_email: email, private_key: key } = config;
    if (config.type !== "service_account" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
        !email || !key) throw new Error();
    const auth = new JWT({ email, key, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
    // Fixed provider endpoint. Never transmit actor IDs, message text or account details.
    return async (message, stillActive) => {
      const { token } = await auth.getAccessToken();
      if (!token || !stillActive()) return;
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = await response.json();
      if (response.status === 404 && data.error?.details?.some((d) => d.errorCode === "UNREGISTERED")) return "remove";
      if (!response.ok) throw new Error();
    };
  } catch {
    // Parsing errors can expose private key material. Keep other channels available.
    console.warn(JSON.stringify({ event: "fcm.configuration_unavailable" }));
    return null;
  }
}

export function installAndroidPush(app, { db, auth, secret, send = configuredSender() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS android_push (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    fingerprint TEXT NOT NULL UNIQUE,
    encrypted TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS android_push_revoke AFTER UPDATE OF revoked_at ON sessions
  WHEN NEW.revoked_at IS NOT NULL BEGIN
    DELETE FROM android_push WHERE session_id = NEW.id;
  END;`);
  const tokens = vault(secret);
  const active = db.prepare("SELECT 1 FROM sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?");
  const status = db.prepare("SELECT 1 FROM android_push WHERE session_id=?");
  const purge = db.prepare("DELETE FROM android_push WHERE session_id IN (SELECT id FROM sessions WHERE expires_at<=?)");
  const remove = db.prepare("DELETE FROM android_push WHERE session_id=? AND fingerprint=?");
  const targets = db.prepare(`SELECT p.*, u.banned_at, u.suspended_until
    FROM android_push p JOIN sessions s ON s.id=p.session_id JOIN users u ON u.id=s.user_id
    WHERE s.user_id=? AND s.revoked_at IS NULL AND s.expires_at>? ORDER BY s.expires_at DESC LIMIT 10`);
  const apiPath = "/api/me/android-push";
  function allowed({ user }) {
    return user.jti && active.get(user.jti, user.id, Date.now());
  }
  app.get(apiPath, auth, (req, res) => {
    res.set("Cache-Control", "no-store").json({
      available: Boolean(send && allowed(req)), enabled: Boolean(allowed(req) && status.get(req.user.jti)),
    });
  });
  app.put(apiPath, auth, (req, res) => {
    if (!send) return res.status(503).json({ error: "Notificações Android não configuradas no servidor." });
    if (!allowed(req)) return res.status(403).json({ error: "Entre novamente para ativar notificações." });
    const token = req.body?.token;
    if (typeof token !== "string" || !/^[\w:-]{32,4096}$/.test(token)) {
      return res.status(400).json({ error: "Registro Android inválido." });
    }
    const encrypted = tokens.seal(token, "android-push:" + req.user.jti);
    purge.run(Date.now());
    // One subscription per session. Reassign a device when its owner switches accounts.
    db.prepare("INSERT OR REPLACE INTO android_push(session_id,fingerprint,encrypted) VALUES (?,?,?)")
      .run(req.user.jti, createHash("sha256").update(token).digest("hex"), encrypted);
    res.sendStatus(204);
  });
  app.delete(apiPath, auth, (req, res) => {
    if (allowed(req)) db.prepare("DELETE FROM android_push WHERE session_id=?").run(req.user.jti);
    res.sendStatus(204);
  });

  // Coalesce bursts. The in-app notifications table remains authoritative.
  const pending = new Set();
  return async (userId) => {
    if (!send || pending.has(userId) || pending.size >= 16) return;
    pending.add(userId);
    try {
      await Promise.resolve(); // Run after the notification transaction.
      for (const row of targets.all(userId, Date.now())) {
        if (restriction(row)) continue;
        const { encrypted, session_id: session, fingerprint } = row;
        const stillActive = () => db.open && targets.all(userId, Date.now())
          .some((r) => r.session_id === session && r.fingerprint === fingerprint && !restriction(r));
        try {
          const token = tokens.open(encrypted, "android-push:" + session);
          if (!stillActive()) continue;
          const result = await send({
            token,
            notification: { title: "DataTree", body: "Você tem novas notificações." },
            android: { ttl: "300s", collapse_key: "notices", notification: { tag: "notices" } },
          }, stillActive);
          if (result === "remove" && db.open) remove.run(session, fingerprint);
        } catch {
          console.warn(JSON.stringify({ event: "fcm.delivery_failed" }));
        }
      }
    } catch {
      if (db.open) console.warn(JSON.stringify({ event: "fcm.unavailable" }));
    } finally {
      pending.delete(userId);
    }
  };
}
