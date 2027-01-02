import { auditContext, recordDecision } from "./security/moderation-fields.js";
// Titles are separate from the editable profession in users.role.
export function migrateModeration(db) {
  const add = (table, name, definition) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };
  add("users", "account_role", "TEXT NOT NULL DEFAULT 'usuario' CHECK(account_role IN ('dev','staff','usuario'))");
  add("users", "banned_at", "TEXT");
  add("users", "suspended_until", "TEXT");
  add("users", "penalty_reason", "TEXT NOT NULL DEFAULT ''");
  add("posts", "removed_at", "TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS moderation_log (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, target_id TEXT,
    post_id TEXT, action TEXT NOT NULL, reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reposts (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, PRIMARY KEY(post_id,user_id)
  );`);
}

export const permissions = (user) => ({
  moderatePosts: ["dev", "staff"].includes(user?.account_role),
  suspendUsers: ["dev", "staff"].includes(user?.account_role),
  banUsers: user?.account_role === "dev",
  manageStaff: user?.account_role === "dev",
});

export function restriction(user) {
  if (user.banned_at)
    return { code: "ACCOUNT_BANNED", error: "Esta conta foi banida.", reason: user.penalty_reason };
  if (user.suspended_until && Date.parse(user.suspended_until) > Date.now())
    return {
      code: "ACCOUNT_SUSPENDED", error: `Acesso suspenso até ${new Date(user.suspended_until).toLocaleString("pt-BR", { timeZone: "America/Fortaleza" })}.`,
      until: user.suspended_until, reason: user.penalty_reason,
    };
  return null;
}

export function canModerate(actor, target) {
  return actor.id !== target.id && target.account_role !== "dev" &&
    (actor.account_role === "dev" || (actor.account_role === "staff" && target.account_role === "usuario"));
}

export function installModeration(app, { db, vault, penalties, auth, getUser, publicUser, text, invalid, id, now }) {
  const moderator = (req, res, next) => {
    if (!permissions(req.account).suspendUsers)
      return res.status(403).json({ error: "Apenas dev e staff podem moderar." });
    next();
  };
  const log = (req, target, action, reason, postId = null) => {
    recordDecision(db,vault,{id:id(),actor:req.user.id,target,post:postId,action,reason,at:now()});
  };
  const reasonFor = (req) => text(req.body?.reason, "Motivo", 1000, { required: true });
  const manageable = (req, res) => {
    const target = getUser(req.params.id);
    if (!target) { res.status(404).json({ error: "Conta não encontrada." }); return null; }
    if (!canModerate(req.account, target)) {
      res.status(403).json({ error: "Você não pode moderar esta conta." }); return null;
    }
    return target;
  };
  const serialize = (u, viewerId) => ({
    ...publicUser(u, viewerId), banned: !!u.banned_at,
    suspendedUntil: u.suspended_until, penaltyReason: penalties.read(u.id),
  });
  app.get("/api/moderation/users", auth, moderator, (req, res) => {
    const q = `%${String(req.query.q || "").trim()}%`;
    res.json(db.prepare("SELECT * FROM users WHERE name LIKE ? OR username LIKE ? ORDER BY name LIMIT 100")
      .all(q, q).map((u) => serialize(u, req.user.id)));
  });
  app.get("/api/moderation/log", auth, moderator, (req, res) => {
    res.json(db.prepare(`SELECT l.*, a.username AS actor, t.username AS target
      FROM moderation_log l LEFT JOIN users a ON a.id=l.actor_id
      LEFT JOIN users t ON t.id=l.target_id ORDER BY l.created_at DESC, l.rowid DESC LIMIT 100`).all()
      .map(({sealed,...row})=>({...row,reason:vault.open(sealed,auditContext(row))})));
  });
  app.patch("/api/moderation/users/:id/title", auth, moderator, (req, res) => {
    if (!permissions(req.account).manageStaff)
      return res.status(403).json({ error: "Apenas dev pode dar ou retirar o título staff." });
    const target = manageable(req, res);
    if (!target) return;
    const title = req.body?.title;
    if (!["staff", "usuario"].includes(title)) throw invalid("Escolha staff ou usuario.");
    const reason = reasonFor(req);
    db.transaction(() => {
      db.prepare("UPDATE users SET account_role=? WHERE id=?").run(title, target.id);
      log(req, target.id, `title:${title}`, reason);
    })();
    res.json(serialize(getUser(target.id), req.user.id));
  });
  app.post("/api/moderation/users/:id/penalty", auth, moderator, (req, res) => {
    const target = manageable(req, res);
    if (!target) return;
    const { action, days } = req.body || {};
    if (!["suspend", "ban", "clear"].includes(action)) throw invalid("Penalidade inválida.");
    if ((action === "ban" || target.banned_at) && !permissions(req.account).banUsers)
      return res.status(403).json({ error: "Apenas dev pode banir ou remover um banimento." });
    if (action === "suspend" && (!Number.isInteger(days) || days < 1 || days > 365))
      throw invalid("A suspensão deve durar entre 1 e 365 dias inteiros.");
    const reason = reasonFor(req);
    const until = action === "suspend" ? new Date(Date.now() + days * 86400000).toISOString() : null;
    db.transaction(() => {
      db.prepare("UPDATE users SET banned_at=?,suspended_until=? WHERE id=?")
        .run(action === "ban" ? now() : null, until, target.id);
      penalties.set(target.id,action === "clear" ? "" : reason);
      log(req, target.id, action, action === "suspend" ? `${days} dia(s): ${reason}` : reason);
    })();
    res.json(serialize(getUser(target.id), req.user.id));
  });
  app.post("/api/moderation/posts/:id/remove", auth, moderator, (req, res) => {
    const post = db.prepare("SELECT * FROM posts WHERE id=? AND removed_at IS NULL").get(req.params.id);
    if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
    if (!canModerate(req.account, getUser(post.author_id)))
      return res.status(403).json({ error: "Você não pode moderar esta publicação." });
    const reason = reasonFor(req);
    db.transaction(() => {
      db.prepare("UPDATE posts SET removed_at=? WHERE id=?").run(now(), post.id);
      log(req, post.author_id, "remove-post", reason, post.id);
    })();
    res.status(204).end();
  });
}
