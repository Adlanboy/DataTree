export function installFeedMutes(app, { db, auth, canSeeUser, now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS feed_mutes (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    CHECK(owner_id<>target_id),
    PRIMARY KEY(owner_id,target_id)
  );
  CREATE INDEX IF NOT EXISTS idx_feed_mutes_target ON feed_mutes(target_id)`);
  const list = db.prepare(`SELECT m.target_id AS id,
    CASE WHEN u.public_profile=1 THEN u.name END AS name,
    CASE WHEN u.public_profile=1 THEN u.username END AS username
    FROM feed_mutes m JOIN users u ON u.id=m.target_id WHERE m.owner_id=?
    ORDER BY m.created_at DESC,m.target_id DESC`);
  const find = db.prepare("SELECT 1 FROM feed_mutes WHERE owner_id=? AND target_id=?");
  const insert = db.prepare("INSERT OR IGNORE INTO feed_mutes(owner_id,target_id,created_at) VALUES (?,?,?)");
  const remove = db.prepare("DELETE FROM feed_mutes WHERE owner_id=? AND target_id=?");
  const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

  app.get("/api/me/feed-mutes", noStore, auth, (req, res) => res.json(list.all(req.user.id)));
  app.put("/api/me/feed-mutes/:id", noStore, auth, (req, res) => {
    const target = req.params.id;
    if (target === req.user.id) return res.status(400).json({ error: "Você não pode silenciar o próprio perfil." });
    if (!canSeeUser(req.user.id, target)) return res.status(404).json({ error: "Perfil não encontrado." });
    insert.run(req.user.id, target, now());
    return res.json({ feedMuted: true });
  });
  app.delete("/api/me/feed-mutes/:id", noStore, auth, (req, res) => {
    remove.run(req.user.id, req.params.id);
    return res.json({ feedMuted: false });
  });

  return { has: (owner, target) => !!find.get(owner, target) };
}
