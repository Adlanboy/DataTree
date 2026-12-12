export function migrateMessageBlocks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS message_blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    CHECK(blocker_id<>blocked_id),
    PRIMARY KEY(blocker_id,blocked_id)
  );
  CREATE INDEX IF NOT EXISTS idx_message_blocks_other ON message_blocks(blocked_id);`);
}

const policies = new Set(["everyone", "following", "none"]);

export function installMessagePrivacy(app, { db, auth, getUser, restriction, invalid, now, onChange }) {
  if (!db.prepare("PRAGMA table_info(users)").all().some((column) => column.name === "message_policy")) {
    db.exec(`ALTER TABLE users ADD COLUMN message_policy TEXT NOT NULL DEFAULT 'everyone'
      CHECK(message_policy IN ('everyone','following','none'))`);
  }
  migrateMessageBlocks(db);
  const columns = db.prepare("PRAGMA table_info(users)").all().map((column) => column.name);
  if (!columns.includes("show_receipts")) db.exec("ALTER TABLE users ADD COLUMN show_receipts INTEGER NOT NULL DEFAULT 1");
  if (!columns.includes("show_activity")) db.exec("ALTER TABLE users ADD COLUMN show_activity INTEGER NOT NULL DEFAULT 0");
  const activity = new Map();
  const hasChat = db.prepare(`SELECT 1 FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`);
  const cleanup = setInterval(() => {
    if (!db.open) return clearInterval(cleanup);
    for (const [person,status] of activity) if (Date.now() - status.at > 86400000) activity.delete(person);
  }, 60000);
  cleanup.unref();
  const blocked = db.prepare("SELECT 1 FROM message_blocks WHERE blocker_id=? AND blocked_id=?");
  const follows = db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?");
  const protectedResponse = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

  function canSend(senderId, target) {
    if (senderId === target.id) return !restriction(target);
    if (blocked.get(senderId, target.id) || blocked.get(target.id, senderId) || restriction(target)) return false;
    if (target.message_policy === "none") return false;
    return target.message_policy !== "following" || !!follows.get(target.id, senderId);
  }
  function permissions(senderId, target) {
    return { canSend: canSend(senderId, target), blockedByMe: !!blocked.get(senderId, target.id) };
  }
  function profile(owner) {
    const blockedAccounts = db.prepare(`SELECT u.id,u.name,u.username FROM message_blocks b
      JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC,u.username`).all(owner.id);
    return { policy: owner.message_policy, blocked: blockedAccounts, receipts: !!owner.show_receipts, activity: !!owner.show_activity };
  }

  app.get("/api/me/message-privacy", auth, protectedResponse, (req, res) => res.json(profile(req.account)));
  app.patch("/api/me/message-privacy", auth, protectedResponse, (req, res) => {
    const policy = req.body?.policy;
    if (!policies.has(policy)) throw invalid("Escolha quem pode mandar mensagens.");
    const { receipts=!!req.account.show_receipts, activity:show=!!req.account.show_activity } = req.body;
    if (typeof receipts !== "boolean" || typeof show !== "boolean") throw invalid("Escolha de privacidade inválida.");
    db.prepare("UPDATE users SET message_policy=?,show_receipts=?,show_activity=? WHERE id=?")
      .run(policy, Number(receipts), Number(show), req.user.id);
    if (!show) activity.delete(req.user.id);
    onChange(req.user.id);
    res.json(profile(getUser(req.user.id)));
  });
  app.put("/api/messages/activity/:id", auth, protectedResponse, (req, res) => {
    const mode = req.body?.mode;
    if (!["typing","recording","idle"].includes(mode)) throw invalid("Atividade inválida.");
    const me = req.user.id, other = getUser(req.params.id);
    if (req.account.show_activity && other && me !== other.id && canSend(me,other) && canSend(other.id,req.account)
        && hasChat.get(me,other.id,other.id,me)) {
      const prior = activity.get(me);
      const at = Date.now();
      if (!prior || at - prior.at >= 900 || mode === "idle") {
        activity.set(me,{mode,at,to:other.id});
        if (mode !== "idle" || prior?.mode !== "idle" || at-prior.at>45000) onChange(other.id);
      }
    }
    res.sendStatus(204);
  });
  app.get("/api/messages/permissions/:id", auth, protectedResponse, (req, res) => {
    const other = getUser(req.params.id);
    if (!other) return res.status(404).json({ error: "Conversa indisponível." });
    const result = permissions(req.user.id, other);
    if (result.canSend && canSend(other.id,req.account) && other.id !== req.user.id) {
      const state = activity.get(other.id);
      if (req.account.show_activity) result.broadcast = true;
      if (other.show_activity && state && state.to === req.user.id)
        result.activity = { mode: state.mode, at: state.at };
    }
    res.json(result);
  });
  app.put("/api/messages/blocks/:id", auth, protectedResponse, (req, res) => {
    const other = getUser(req.params.id);
    if (!other || other.id === req.user.id) throw invalid("Esta conta não pode ser bloqueada.");
    db.prepare("INSERT OR IGNORE INTO message_blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)")
      .run(req.user.id, other.id, now());
    onChange(req.user.id);
    res.json(permissions(req.user.id, other));
  });
  app.delete("/api/messages/blocks/:id", auth, protectedResponse, (req, res) => {
    db.prepare("DELETE FROM message_blocks WHERE blocker_id=? AND blocked_id=?").run(req.user.id, req.params.id);
    onChange(req.user.id);
    const other = getUser(req.params.id);
    res.json(other ? permissions(req.user.id, other) : { canSend: false, blockedByMe: false });
  });
  return canSend;
}
