import { canModerate, permissions } from "./moderation.js";

const categories = new Set(["spam", "harassment", "inappropriate", "other"]);
const dailyLimit = 12;
const dayMs = 86400000;

export function installReports(app, { db, auth, canSeeUser, getUser, invalid, text, id, now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS post_reports (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL,
    closed_at TEXT, content_snapshot TEXT,
    PRIMARY KEY (post_id, reporter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_reports_reporter ON post_reports(reporter_id,created_at);
  CREATE INDEX IF NOT EXISTS idx_reports_open ON post_reports(post_id,created_at) WHERE closed_at IS NULL;`);
  if (!db.prepare("PRAGMA table_info(post_reports)").all().some((column) => column.name === "content_snapshot"))
    db.exec("ALTER TABLE post_reports ADD COLUMN content_snapshot TEXT");
  const activePost = db.prepare("SELECT * FROM posts WHERE id=? AND removed_at IS NULL");
  const moderator = (req, res, next) => {
    if (!permissions(req.account).moderatePosts)
      return res.status(403).json({ error: "Somente a moderação pode revisar denúncias." });
    res.set("Cache-Control", "private, no-store");
    next();
  };

  app.post("/api/posts/:id/report", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = activePost.get(req.params.id);
    if (!post || !canSeeUser(req.user.id, post.author_id))
      return res.status(404).json({ error: "Publicação não encontrada." });
    if (post.author_id === req.user.id) throw invalid("Você não pode denunciar sua própria publicação.");
    const exists = db.prepare("SELECT 1 FROM post_reports WHERE post_id=? AND reporter_id=?").get(post.id, req.user.id);
    if (exists) return res.json({ received: true });
    const category = req.body?.category;
    if (!categories.has(category)) throw invalid("Selecione o motivo da denúncia.");
    const details = text(req.body?.details ?? "", "Detalhes", 500, { required: category === "other" });
    const since = new Date(Date.now() - dayMs).toISOString();
    const count = db.prepare("SELECT COUNT(*) n FROM post_reports WHERE reporter_id=? AND created_at>?")
      .get(req.user.id, since).n;
    if (count >= dailyLimit) return res.status(429).json({ error: "Você atingiu o limite diário de denúncias." });
    db.prepare("INSERT OR IGNORE INTO post_reports(post_id,reporter_id,category,details,created_at,content_snapshot) VALUES (?,?,?,?,?,?)")
      .run(post.id, req.user.id, category, details, now(), (post.content || "").slice(0, 220));
    res.status(201).json({ received: true });
  });

  app.get("/api/moderation/reports", auth, moderator, (req, res) => {
    const rows = db.prepare(`SELECT p.id, p.content, u.id AS authorId, u.account_role, u.username, u.public_profile,
      COUNT(*) AS count, MIN(r.created_at) AS firstReport
      FROM post_reports r JOIN posts p ON p.id=r.post_id JOIN users u ON u.id=p.author_id
      WHERE r.closed_at IS NULL AND p.removed_at IS NULL GROUP BY p.id
      ORDER BY firstReport ASC,p.id LIMIT 30`).all();
    const summaries = db.prepare(`SELECT category,details,content_snapshot FROM post_reports
      WHERE post_id=? AND closed_at IS NULL ORDER BY created_at ASC, rowid ASC LIMIT 5`);
    res.json(rows.map((row) => ({
      id: row.id, author: row.username, count: row.count,
      excerpt: row.public_profile ? (row.content || "").slice(0, 220) : null,
      reports: summaries.all(row.id).map(({ category, details, content_snapshot }) => ({
        category, details, excerpt: row.public_profile ? content_snapshot : null,
      })),
      canReview: canModerate(req.account, { id: row.authorId, account_role: row.account_role }),
    })));
  });

  app.post("/api/moderation/reports/:id/close", auth, moderator, (req, res) => {
    const post = activePost.get(req.params.id);
    if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
    if (!canModerate(req.account, getUser(post.author_id)))
      return res.status(403).json({ error: "Você não pode revisar denúncias desta publicação." });
    const reason = text(req.body?.reason, "Motivo da revisão", 1000, { required: true });
    db.transaction(() => {
      const result = db.prepare("UPDATE post_reports SET closed_at=? WHERE post_id=? AND closed_at IS NULL").run(now(), post.id);
      if (result.changes) db.prepare(`INSERT INTO moderation_log (id,actor_id,target_id,post_id,action,reason,created_at)
        VALUES (?,?,?,?,?,?,?)`).run(id(), req.user.id, post.author_id, post.id, "close-reports", reason, now());
    })();
    res.status(204).end();
  });
}
