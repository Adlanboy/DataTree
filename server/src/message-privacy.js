const policies = new Set(["everyone", "following", "none"]);

export function installMessagePrivacy(app, { db, auth, getUser, restriction, invalid, now, onChange }) {
  if (!db.prepare("PRAGMA table_info(users)").all().some((column) => column.name === "message_policy")) {
    db.exec(`ALTER TABLE users ADD COLUMN message_policy TEXT NOT NULL DEFAULT 'everyone'
      CHECK(message_policy IN ('everyone','following','none'))`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS message_blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    CHECK(blocker_id<>blocked_id),
    PRIMARY KEY(blocker_id,blocked_id)
  );
  CREATE INDEX IF NOT EXISTS idx_message_blocks_other ON message_blocks(blocked_id);`);
  const blocked = db.prepare("SELECT 1 FROM message_blocks WHERE blocker_id=? AND blocked_id=?");
  const follows = db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?");
  const protectedResponse = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

  function canSend(senderId, target) {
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
    return { policy: owner.message_policy, blocked: blockedAccounts };
  }

  app.get("/api/me/message-privacy", auth, protectedResponse, (req, res) => res.json(profile(req.account)));
  app.patch("/api/me/message-privacy", auth, protectedResponse, (req, res) => {
    const policy = req.body?.policy;
    if (!policies.has(policy)) throw invalid("Escolha quem pode mandar mensagens.");
    db.prepare("UPDATE users SET message_policy=? WHERE id=?").run(policy, req.user.id);
    onChange(req.user.id);
    res.json(profile(getUser(req.user.id)));
  });
  app.get("/api/messages/permissions/:id", auth, protectedResponse, (req, res) => {
    const other = getUser(req.params.id);
    if (!other) return res.status(404).json({ error: "Conversa indisponível." });
    res.json(permissions(req.user.id, other));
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
