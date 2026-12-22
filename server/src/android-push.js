import { createHash, createPrivateKey } from "node:crypto";
import { vault } from "./security/vault.js";
import { readFileSync } from "node:fs";
import { JWT } from "google-auth-library";
import { restriction } from "./moderation.js";

// FCM HTTP v1. A timeout after submission is ambiguous, so only retry
// explicit temporary refusals. Never follow redirects with credentials.
export function fcmSender(project,auth,request=fetch) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) throw new Error("Projeto inválido.");
  return async (message,stillActive)=>{
    const {token}=await auth.getAccessToken();
    if (!token || !stillActive()) return;
    const response=await request(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`,{
      method:"POST", redirect:"error", signal:AbortSignal.timeout(10000),
      headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
      body:JSON.stringify({message}),
    });
    if ([429,500,503].includes(response.status)) {
      const header=response.headers.get("Retry-After")?.trim() || "";
      const wait=/^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header)-Date.now();
      await response.body?.cancel();
      return {retryMs:Math.max(response.status===429 ? 60000 : 10000,wait || 0)};
    }
    if (response.status===404) {
      const data=await response.json();
      if (data.error?.details?.some(d=>d.errorCode==="UNREGISTERED")) return "remove";
    } else await response.body?.cancel();
    if (!response.ok) throw new Error("Envio recusado.");
  };
}

function configuredSender() {
  if (!process.env.DATATREE_FCM_CREDENTIALS) return null;
  try {
    const config = JSON.parse(readFileSync(process.env.DATATREE_FCM_CREDENTIALS, "utf8"));
    const { project_id: project, client_email: email, private_key: key } = config;
    if (config.type !== "service_account" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
        !email || !key) throw new Error();
    const parsed=createPrivateKey(key);
    if (parsed.asymmetricKeyType!=="rsa" || !(parsed.asymmetricKeyDetails?.modulusLength>=2048)) throw new Error();
    const auth = new JWT({ email, key, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
    return fcmSender(project,auth);
  } catch {
    // Parsing errors can expose private key material. Keep other channels available.
    console.warn(JSON.stringify({ event: "fcm.configuration_unavailable" }));
    return null;
  }
}

export function installAndroidPush(app, { db, auth, secret, send = configuredSender(), schedule = setTimeout, eligible = () => true }) {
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
  const targets = db.prepare(`SELECT p.session_id,p.fingerprint
    FROM android_push p JOIN sessions s ON s.id=p.session_id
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

  // Keep just the routing identifiers in memory. Re-read the current grant,
  // session and device at every attempt, including after token acquisition.
  const pending=new Set(), deferred=new Map();
  const device=db.prepare(`SELECT p.encrypted,u.banned_at,u.suspended_until
    FROM android_push p JOIN sessions s ON s.id=p.session_id JOIN users u ON u.id=s.user_id
    WHERE s.id=? AND p.fingerprint=? AND s.user_id=? AND s.revoked_at IS NULL AND s.expires_at>?`);
  const current=job=>{
    if (!db.open || Date.now()>=job.until || !eligible(job.user,job.notice)) return;
    const row=device.get(job.session,job.fingerprint,job.user,Date.now());
    if (row && !restriction(row)) return row;
  };
  function defer(job,delay) {
    if (job.attempt>=2 || deferred.size>=128 || deferred.has(job.session)) return;
    const wait=Math.max(delay,10000*2**job.attempt)+Math.floor(Math.random()*1000);
    if (Date.now()+wait>=job.until) return;
    job.attempt++;
    deferred.set(job.session,job);
    schedule(async()=>{
      if (deferred.get(job.session)!==job) return;
      deferred.delete(job.session);
      await deliver(job);
    },wait)?.unref?.();
  }
  async function deliver(job) {
    try {
      const row=current(job);
      if (!row) return;
      const token=tokens.open(row.encrypted,"android-push:"+job.session);
      const ttl=Math.max(1,Math.ceil((job.until-Date.now())/1000));
      const result=await send({
        token,
        notification:{title:"DataTree",body:"Você tem novas notificações."},
        android:{ttl:ttl+"s",collapse_key:"notices",notification:{tag:"notices"}},
      },()=>Boolean(current(job)));
      if (result==="remove" && db.open) remove.run(job.session,job.fingerprint);
      else if (result?.retryMs && current(job)) defer(job,result.retryMs);
    } catch {
      console.warn(JSON.stringify({event:"fcm.delivery_failed"}));
    }
  }
  return async (user,notice)=>{
    if (!send || pending.has(user) || pending.size>=16) return;
    pending.add(user);
    try {
      await Promise.resolve(); // Run after the notification transaction.
      if (!db.open || !eligible(user,notice)) return;
      for (const {session_id:session,fingerprint} of targets.all(user,Date.now())) {
        const scheduled=deferred.get(session);
        if (scheduled?.fingerprint===fingerprint) {
          scheduled.notice=notice;
          continue;
        }
        deferred.delete(session);
        await deliver({session,fingerprint,user,notice,attempt:0,until:Date.now()+300000});
      }
    } catch {
      if (db.open) console.warn(JSON.stringify({event:"fcm.unavailable"}));
    } finally {
      pending.delete(user);
    }
  };
}
