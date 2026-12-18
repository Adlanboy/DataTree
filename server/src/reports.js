import { protectCases } from "./security/case-fields.js";
import { commentVisibility } from "./feed-schema.js";
import { canModerate, permissions } from "./moderation.js";

const categories = new Set(["spam", "harassment", "inappropriate", "other"]);
const dailyLimit = 12;
const dayMs = 86400000;

export function installReports(app, { db, vault, auth, canViewPost, getUser, invalid, text, id, now }) {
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
  db.exec(`CREATE TABLE IF NOT EXISTS comment_reports (
    comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL,
    closed_at TEXT, content_snapshot TEXT,
    PRIMARY KEY(comment_id,reporter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_comment_reports_reporter ON comment_reports(reporter_id,created_at);
  CREATE INDEX IF NOT EXISTS idx_comment_reports_open ON comment_reports(comment_id,created_at) WHERE closed_at IS NULL;`);
  if (!db.prepare("PRAGMA table_info(moderation_log)").all().some((column) => column.name === "comment_id"))
    db.exec("ALTER TABLE moderation_log ADD COLUMN comment_id TEXT");
  const fields={
    post:protectCases(db,vault,"post_reports"),
    comment:protectCases(db,vault,"comment_reports")
  };
  function saveReport(kind,target,reporter_id,category,details,content){
    const created_at=now();
    const column=kind==="post"?"post_id":"comment_id";
    const sealed=fields[kind].seal({[column]:target,reporter_id,category,created_at},
      {details,excerpt:content.slice(0,220)});
    db.prepare(`INSERT OR IGNORE INTO ${kind}_reports(${column},reporter_id,category,details,created_at,content_snapshot,sealed)
      VALUES (?,?,?,'',?,NULL,?)`).run(target,reporter_id,category,created_at,sealed);
  }
  const activePost = db.prepare("SELECT * FROM posts WHERE id=? AND removed_at IS NULL");
  const openComment = db.prepare(`SELECT c.id,c.user_id,c.text,c.post_id,p.author_id AS post_author_id
    FROM comments c JOIN posts p ON p.id=c.post_id
    WHERE c.id=? AND c.deleted_at IS NULL AND p.removed_at IS NULL`);
  const reportCount = db.prepare(`SELECT
    (SELECT COUNT(*) FROM post_reports WHERE reporter_id=@reporter AND created_at>@since) +
    (SELECT COUNT(*) FROM comment_reports WHERE reporter_id=@reporter AND created_at>@since) AS count`);
  const overLimit = (reporter) => reportCount.get({
    reporter, since: new Date(Date.now() - dayMs).toISOString(),
  }).count >= dailyLimit;
  function reportDetails(body) {
    const category = body?.category;
    if (!categories.has(category)) throw invalid("Selecione o motivo da denúncia.");
    return { category, details: text(body?.details ?? "", "Detalhes", 500, { required: category === "other" }) };
  }
  const moderator = (req, res, next) => {
    if (!permissions(req.account).moderatePosts)
      return res.status(403).json({ error: "Somente a moderação pode revisar denúncias." });
    res.set("Cache-Control", "private, no-store");
    next();
  };

  app.post("/api/posts/:id/report", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = activePost.get(req.params.id);
    if (!post || !canViewPost(req.user.id, post))
      return res.status(404).json({ error: "Publicação não encontrada." });
    if (post.author_id === req.user.id) throw invalid("Você não pode denunciar sua própria publicação.");
    const exists = db.prepare("SELECT 1 FROM post_reports WHERE post_id=? AND reporter_id=?").get(post.id, req.user.id);
    if (exists) return res.json({ received: true });
    const { category, details } = reportDetails(req.body);
    if (overLimit(req.user.id)) return res.status(429).json({ error: "Você atingiu o limite diário de denúncias." });
    saveReport("post",post.id,req.user.id,category,details,post.content || "");
    res.status(201).json({ received: true });
  });

  app.post("/api/posts/:postId/comments/:id/report", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const comment = openComment.get(req.params.id);
    if (!comment || comment.post_id !== req.params.postId || !canViewPost(req.user.id, { id: comment.post_id })
      || !db.prepare(`SELECT 1 FROM comments c WHERE c.id=@id AND ${commentVisibility("c")}`).get({ viewer: req.user.id, id: comment.id }))
      return res.status(404).json({ error: "Comentário não encontrado." });
    if (comment.user_id === req.user.id) throw invalid("Você não pode denunciar seu próprio comentário.");
    const prior = db.prepare("SELECT 1 FROM comment_reports WHERE comment_id=? AND reporter_id=?")
      .get(comment.id, req.user.id);
    if (prior) return res.json({ received: true });
    const { category, details } = reportDetails(req.body);
    if (overLimit(req.user.id)) return res.status(429).json({ error: "Você atingiu o limite diário de denúncias." });
    saveReport("comment",comment.id,req.user.id,category,details,comment.text);
    return res.status(201).json({ received: true });
  });

  app.get("/api/moderation/reports", auth, moderator, (req, res) => {
    const rows = db.prepare(`SELECT 'post' AS kind, p.id AS targetId, p.content, u.id AS authorId, u.account_role, u.username,
      (u.public_profile AND p.audience='profile' AND p.story_until IS NULL) AS isPublic, COUNT(*) AS count, MIN(r.created_at) AS firstReport
      FROM post_reports r JOIN posts p ON p.id=r.post_id JOIN users u ON u.id=p.author_id
      WHERE r.closed_at IS NULL AND p.removed_at IS NULL GROUP BY p.id
      UNION ALL
      SELECT 'comment', c.id,c.text,u.id,u.account_role,u.username,
      (u.public_profile AND parent.public_profile AND p.audience='profile' AND p.story_until IS NULL),COUNT(*),MIN(r.created_at)
      FROM comment_reports r JOIN comments c ON c.id=r.comment_id
      JOIN posts p ON p.id=c.post_id JOIN users parent ON parent.id=p.author_id JOIN users u ON u.id=c.user_id
      WHERE r.closed_at IS NULL AND c.deleted_at IS NULL AND p.removed_at IS NULL GROUP BY c.id
      ORDER BY firstReport ASC,targetId,kind LIMIT 30`).all();
    const summaries = {
      post: db.prepare(`SELECT post_id,reporter_id,category,created_at,sealed FROM post_reports
        WHERE post_id=? AND closed_at IS NULL ORDER BY created_at ASC,rowid ASC LIMIT 5`),
      comment: db.prepare(`SELECT comment_id,reporter_id,category,created_at,sealed FROM comment_reports
        WHERE comment_id=? AND closed_at IS NULL ORDER BY created_at ASC,rowid ASC LIMIT 5`),
    };
    res.json(rows.map((row) => ({
      id: row.targetId, ...(row.kind === "comment" ? { kind: "comment" } : {}), author: row.username, count: row.count,
      excerpt: row.isPublic ? (row.content || "").slice(0, 220) : null,
      reports: summaries[row.kind].all(row.targetId).map(report => {
        const {details,excerpt}=fields[row.kind].open(report);
        return {category:report.category,details,excerpt:row.isPublic?excerpt:null};
      }),
      canReview: canModerate(req.account, { id: row.authorId, account_role: row.account_role }),
    })));
  });

  app.post("/api/moderation/comment-reports/:id/:decision", auth, moderator, (req, res) => {
    const { decision } = req.params;
    if (decision !== "close" && decision !== "remove") return res.status(404).end();
    const comment = openComment.get(req.params.id);
    if (!comment) return res.status(404).json({ error: "Comentário não encontrado." });
    if (!canModerate(req.account, getUser(comment.user_id)))
      return res.status(403).json({ error: "Você não pode revisar denúncias deste comentário." });
    const reason = text(req.body?.reason, "Motivo da revisão", 1000, { required: true });
    const done = db.transaction(() => {
      const timestamp = now();
      const result = db.prepare("UPDATE comment_reports SET closed_at=? WHERE comment_id=? AND closed_at IS NULL")
        .run(timestamp, comment.id);
      if (!result.changes) return false;
      if (decision === "remove") db.prepare("UPDATE comments SET text='',edited_at=NULL,deleted_at=? WHERE id=?")
        .run(timestamp, comment.id);
      db.prepare(`INSERT INTO moderation_log(id,actor_id,target_id,post_id,comment_id,action,reason,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(id(), req.user.id, comment.user_id, comment.post_id, comment.id,
        decision === "remove" ? "remove-comment" : "close-comment-reports", reason, timestamp);
      return true;
    })();
    if (!done) return res.status(404).json({ error: "Não há denúncias abertas para este comentário." });
    res.status(204).end();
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
