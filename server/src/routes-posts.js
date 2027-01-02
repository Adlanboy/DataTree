import { rejectRepeated } from "./security/spam.js";
import { installReports } from "./reports.js";
import { createTimeline, postVisibility, commentVisibility } from "./feed.js";
import { installPostDrafts } from "./post-drafts.js";
import { installProfilePins } from "./profile-pins.js";
import { installBookmarkCollections } from "./bookmark-collections.js";
import { installProfileNetwork } from "./profile-network.js";

export function installPostRoutes(app, {
  db, invalid, text, bodyText, now, id, getUser, canSeeUser, canAccessFile,
  createNotification, repetitionDelay, auth, serializePage, serializePost,
  feed, canViewPost, vault
}) {
  // ---------- Feed / posts ----------
  const timelineLimit = 50;
  const getTimeline = createTimeline(db, { now, invalid, limit: timelineLimit });
  const feedHead = (row) => row ? timelineCursor(row.timeline_at, row.id) : "empty";
  app.get("/api/feed/head", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const [top] = getTimeline(req.user.id, req.query.scope ?? "community", null, true);
    res.json({ head: feedHead(top) });
  });
  app.get("/api/feed", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const before = beforeTimeline(req.query.before);
    const rows = getTimeline(req.user.id, req.query.scope ?? "community", before, false);
    if (!before) res.set("X-Feed-Head", feedHead(rows[0]));
    const page = rows.slice(0, timelineLimit);
    if (rows.length > timelineLimit) {
      const last = page.at(-1);
      res.set("X-Next-Cursor", timelineCursor(last.timeline_at, last.id));
    }
    res.json(serializePage(page, req.user.id));
  });
  app.get("/api/videos", auth, (req, res) => {
    const offset = Number(req.query.offset || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw invalid("Página inválida.");
    const rows = db.prepare(`SELECT p.* FROM posts p JOIN users u ON u.id=p.author_id
      JOIN files f ON f.id=p.file_id WHERE ${postVisibility} AND f.mime_type LIKE 'video/%'
      AND p.story_until IS NULL AND (p.publish_at IS NULL OR p.publish_at<=@now)
      AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=@viewer AND h.post_id=p.id)
      AND (f.owner_id=@viewer OR f.visibility='public' OR (f.visibility='followers' AND EXISTS
        (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=f.owner_id)))
      ORDER BY p.created_at DESC, p.rowid DESC LIMIT 11 OFFSET @offset`).all({ viewer: req.user.id, now: now(), offset });
    res.json({ posts: serializePage(rows.slice(0, 10), req.user.id),
      nextOffset: rows.length > 10 ? offset + 10 : null });
  });
  const readProfilePin = installProfilePins(app, { db, auth });
  app.get("/api/users/:username/posts", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const user = db
      .prepare("SELECT * FROM users WHERE username=?")
      .get(req.params.username.toLowerCase());
    if (!user || !canSeeUser(req.user.id, user.id))
      return res.status(404).json({ error: "Perfil não encontrado." });
    const rows = db
      .prepare(
        `SELECT p.*, (p.id IS pin.post_id) AS pinned FROM posts p
        JOIN users u ON u.id=p.author_id
        LEFT JOIN profile_pins pin ON pin.owner_id=p.author_id
        WHERE p.author_id=@author AND ${postVisibility}
        AND (p.story_until IS NULL OR p.highlight=1) AND (p.publish_at IS NULL OR p.publish_at<=@now)
        ORDER BY pinned DESC, p.created_at DESC, p.id DESC`,
      )
      .all({ author: user.id, viewer: req.user.id, now: now() });
    res.json(serializePage(rows, req.user.id, (post) => ({ pinned: Boolean(post.pinned) })));
  });
  const bookmarkPageSize = 20;
  const timelineCursor = (timestamp, postId) => Buffer.from(JSON.stringify([timestamp, postId])).toString("base64url");
  function beforeTimeline(value) {
    if (value === undefined) return null;
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,240}$/.test(value)) throw invalid("Página inválida.");
    let values;
    try { values = JSON.parse(Buffer.from(value, "base64url").toString("utf8")); }
    catch { throw invalid("Página inválida."); }
    if (!Array.isArray(values) || values.length !== 2 ||
        typeof values[0] !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(values[0]) ||
        typeof values[1] !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(values[1])) {
      throw invalid("Página inválida.");
    }
    return values;
  }
  installProfileNetwork(app, { db, auth, canSeeUser, invalid, decodeCursor: beforeTimeline, encodeCursor: timelineCursor });
  const bookmarkCollections = installBookmarkCollections(app, { db, auth, text, id, vault });
  const foldBookmarkSearch = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  db.function("bookmark_search_text", { deterministic: true }, foldBookmarkSearch);
  function sendBookmarks(req, res, { collection, before: cursor }, search = null) {
    res.set("Cache-Control", "private, no-store");
    const before = beforeTimeline(cursor);
    if (collection !== undefined && typeof collection !== "string") throw invalid("Coleção inválida.");
    if (collection !== undefined && collection !== "unfiled" && !bookmarkCollections.owns(req.user.id, collection))
      return res.status(404).json({ error: "Coleção não encontrada." });
    const rows = db.prepare(`SELECT p.*, b.created_at AS bookmarked_at, membership.collection_id
      FROM bookmarks b
      JOIN posts p ON p.id=b.post_id
      JOIN users u ON u.id=p.author_id
      LEFT JOIN bookmark_membership membership ON membership.owner_id=b.user_id AND membership.post_id=b.post_id
      WHERE b.user_id=@viewer AND ${postVisibility}
      ${collection === "unfiled" ? "AND membership.collection_id IS NULL" : collection ? "AND membership.collection_id=?" : ""}
      ${before ? "AND (b.created_at,b.post_id) < (?,?)" : ""}
      ${search ? `AND (instr(bookmark_search_text(COALESCE(p.content,'')), ?) > 0
        OR instr(bookmark_search_text(u.name), ?) > 0 OR instr('@' || u.username, ?) > 0)` : ""}
      ORDER BY b.created_at DESC, b.post_id DESC LIMIT ?`)
      .all({ viewer: req.user.id, now: now() }, ...(collection && collection !== "unfiled" ? [collection] : []),
        ...(before || []), ...(search ? [search, search, search] : []), bookmarkPageSize + 1);
    const page = rows.slice(0, bookmarkPageSize);
    const last = page.at(-1);
    res.json({
      posts: serializePage(page, req.user.id, (row) => ({ collectionId: row.collection_id })),
      nextCursor: rows.length > bookmarkPageSize
        ? timelineCursor(last.bookmarked_at, last.id)
        : null,
    });
  }
  app.get("/api/bookmarks", auth, (req, res) => sendBookmarks(req, res, req.query));
  app.post("/api/bookmarks/search", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  }, auth, (req, res) => {
    const query = foldBookmarkSearch(text(req.body?.query, "Busca", 100, { required: true }));
    if (Array.from(query).length < 2) throw invalid("Digite pelo menos dois caracteres para buscar nos salvos.");
    return sendBookmarks(req, res, req.body, query);
  });
  app.put("/api/posts/:id/bookmark", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    db.prepare("INSERT OR IGNORE INTO bookmarks (user_id,post_id,created_at) VALUES (?,?,?)")
      .run(req.user.id, req.params.id, now());
    res.json({ bookmarked: true });
  });
  app.delete("/api/posts/:id/bookmark", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    db.prepare("DELETE FROM bookmarks WHERE user_id=? AND post_id=?").run(req.user.id, req.params.id);
    res.json({ bookmarked: false });
  });
  app.get("/api/posts/:id", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    res.json(serializePost(post, req.user.id));
  });
  const drafts = installPostDrafts(app, { db, auth, text, id, invalid, now, vault });
  app.post("/api/posts", auth, (req, res) => {
    const body = req.body || {};
    const content = bodyText(body, "content", "", "Publicação", 5000);
    const fileId = body.fileId ?? null;
    const usesDraft = Object.hasOwn(body, "draftRevision");
    if (fileId !== null && typeof fileId !== "string")
      throw invalid("Arquivo inválido.");
    if (!content && !fileId)
      return res.status(400).json({ error: "Escreva algo ou anexe um arquivo." });
    const file = fileId && db.prepare("SELECT * FROM files WHERE id=?").get(fileId);
    if (fileId && (!file || file.owner_id !== req.user.id))
      return res.status(403).json({ error: "Arquivo inválido." });
    const imageAlt = bodyText(body, "imageAlt", "", "Descrição da imagem", 300);
    if (imageAlt && !file?.mime_type?.startsWith("image/")) throw invalid("A descrição precisa de uma imagem anexada.");
    const wait = repetitionDelay(req.user.id, content);
    if (wait) return rejectRepeated(res, wait);
    const post = {
      id: id(),
      author_id: req.user.id,
      content: String(content).trim(),
      file_id: fileId,
      image_alt: imageAlt,
      created_at: now(),
    };
    const created = db.transaction(() => {
      if (usesDraft && !drafts.consume(req.user.id, body.draftRevision)) return false;
      feed.save(post, file, body);
      return true;
    })();
    if (!created) return drafts.conflict(res);
    res.status(201).json(serializePost(feed.find(req.user.id, post.id), req.user.id));
  });
  app.patch("/api/posts/:id", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post || !feed.mayEdit(post, req.user.id)) return res.status(404).json({ error: "Publicação não encontrada." });
    const { editVersion } = req.body || {};
    if (!Number.isSafeInteger(editVersion) || editVersion < 0) throw invalid("Versão da publicação inválida.");
    const content = bodyText(req.body || {}, "content", post.content, "Publicação", 5000);
    const file = post.file_id && db.prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
      .get(post.file_id, post.author_id);
    if (Object.hasOwn(req.body || {}, "imageAlt") && file && !canAccessFile(req.user.id, file))
      throw invalid("Você não tem acesso à descrição desta imagem.");
    const imageAlt = bodyText(req.body || {}, "imageAlt", post.image_alt, "Descrição da imagem", 300);
    if (imageAlt && !file?.mime_type?.startsWith("image/")) throw invalid("A descrição precisa de uma imagem anexada.");
    if (!content && !file) throw invalid("Escreva algo para salvar esta publicação.");
    const conflict = () => res.status(409).json({
      code: "POST_EDIT_CONFLICT", error: "Esta publicação mudou em outra sessão. Confira a versão atual antes de salvar.",
    });
    if (post.edit_version !== editVersion) return conflict();
    if (post.content === content && post.image_alt === imageAlt) return res.json(serializePost(post, req.user.id));
    const update = db.transaction(() => {
      const result = db.prepare(`UPDATE posts SET content=?, image_alt=?, edited_at=?, edit_version=edit_version+1
        WHERE id=? AND author_id=? AND removed_at IS NULL AND edit_version=?`)
        .run(content, imageAlt, now(), post.id, post.author_id, editVersion);
      if (result.changes) feed.index({ ...post, content }, post.content, req.user.id);
      return result;
    })();
    if (!update.changes) return conflict();
    const saved = db.prepare("SELECT * FROM posts WHERE id=?").get(post.id);
    res.json(serializePost(saved, req.user.id));
  });
  app.delete("/api/posts/:id", auth, (req, res) => {
    const p = db
      .prepare("SELECT * FROM posts WHERE id=? AND author_id=? AND removed_at IS NULL")
      .get(req.params.id, req.user.id);
    if (!p) return res.status(404).json({ error: "Publicação não encontrada." });
    db.prepare("DELETE FROM posts WHERE id=?").run(p.id);
    res.status(204).end();
  });
  app.post("/api/posts/:id/like", auth, (req, res) => {
    const p = feed.find(req.user.id, req.params.id);
    if (!p)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const exists = !!db
      .prepare("SELECT 1 FROM likes WHERE post_id=? AND user_id=?")
      .get(p.id, req.user.id);
    if (exists)
      db.prepare("DELETE FROM likes WHERE post_id=? AND user_id=?").run(
        p.id,
        req.user.id,
      );
    else {
      db.prepare(
        "INSERT INTO likes (post_id,user_id,created_at) VALUES (?,?,?)",
      ).run(p.id, req.user.id, now());
      createNotification(
        p.author_id,
        req.user.id,
        "like",
        "curtiu sua publicação.",
        `post:${p.id}`,
      );
    }
    res.json({
      liked: !exists,
      likes: db.prepare("SELECT COUNT(*) n FROM likes WHERE post_id=?").get(p.id)
        .n,
    });
  });
  app.post("/api/posts/:id/repost", auth, (req, res) => {
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const exists = !!db.prepare("SELECT 1 FROM reposts WHERE post_id=? AND user_id=?").get(post.id, req.user.id);
    if (exists) db.prepare("DELETE FROM reposts WHERE post_id=? AND user_id=?").run(post.id, req.user.id);
    else {
      db.prepare("INSERT INTO reposts (post_id,user_id,created_at) VALUES (?,?,?)").run(post.id, req.user.id, now());
      createNotification(post.author_id, req.user.id, "repost", "repostou sua publicação.", `post:${post.id}`);
    }
    res.json({ reposted: !exists, reposts: db.prepare("SELECT COUNT(*) n FROM reposts WHERE post_id=?").get(post.id).n });
  });
  const commentColumns = db.prepare("PRAGMA table_info(comments)").all();
  if (!commentColumns.some((column) => column.name === "parent_id"))
    db.exec("ALTER TABLE comments ADD COLUMN parent_id TEXT REFERENCES comments(id) ON DELETE SET NULL");
  if (!commentColumns.some((column) => column.name === "edited_at"))
    db.exec("ALTER TABLE comments ADD COLUMN edited_at TEXT");
  if (!commentColumns.some((column) => column.name === "edit_version"))
    db.exec("ALTER TABLE comments ADD COLUMN edit_version INTEGER NOT NULL DEFAULT 0");
  if (!commentColumns.some((column) => column.name === "deleted_at"))
    db.exec("ALTER TABLE comments ADD COLUMN deleted_at TEXT");
  db.exec(`CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id) WHERE parent_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_comments_post_time ON comments(post_id,created_at)`);
  app.get("/api/posts/:id/comments", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const rows = db
      .prepare(
        `SELECT c.*,u.name,u.username,i.file_id,(pin.comment_id IS NOT NULL AND c.deleted_at IS NULL) AS pinned,
         (SELECT COUNT(*) FROM comment_likes WHERE comment_id=c.id) AS likes,
         EXISTS (SELECT 1 FROM comment_likes WHERE comment_id=c.id AND user_id=@viewer) AS liked
         FROM comments c JOIN users u ON u.id=c.user_id
         LEFT JOIN comment_images i ON i.comment_id=c.id
         LEFT JOIN comment_pins pin ON pin.post_id=c.post_id AND pin.comment_id=c.id
         WHERE c.post_id=@post AND ${commentVisibility("c")}
         AND (c.deleted_at IS NULL OR EXISTS (SELECT 1 FROM comments r WHERE r.parent_id=c.id AND r.deleted_at IS NULL AND ${commentVisibility("r")}))
         ORDER BY pinned DESC,c.created_at ASC,c.rowid ASC`,
      )
      .all({ post: post.id, viewer: req.user.id });
    res.json(
      rows.map((c) => c.deleted_at ? { id: c.id, parentId: c.parent_id, deleted: true } : {
        ...feed.commentDetails(c, req.user.id),
        id: c.id,
        text: c.text,
        createdAt: c.created_at,
        parentId: c.parent_id,
        editedAt: c.edited_at,
        editVersion: c.edit_version,
        user: { id: c.user_id, name: c.name, username: c.username },
      }),
    );
  });
  app.post("/api/posts/:id/comments", auth, (req, res) => {
    const commentText = text(req.body?.text, "Comentário", 2000, {
      required: true,
    });
    const p = feed.find(req.user.id, req.params.id);
    if (!p)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const requestedParent = req.body?.parentId ?? null;
    let parent = null;
    if (requestedParent !== null) {
      if (typeof requestedParent !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestedParent))
        throw invalid("Comentário inválido.");
      parent = db.prepare(`SELECT id,user_id FROM comments WHERE id=@id AND post_id=@post AND parent_id IS NULL AND deleted_at IS NULL
        AND ${commentVisibility("comments")}`).get({ id: requestedParent, post: p.id, viewer: req.user.id });
      if (!parent) return res.status(404).json({ error: "Comentário original não encontrado nesta publicação." });
    }
    const wait = repetitionDelay(req.user.id, commentText);
    if (wait) return rejectRepeated(res, wait);
    const c = {
      id: id(),
      post_id: p.id,
      user_id: req.user.id,
      text: commentText,
      created_at: now(),
      parent_id: parent?.id ?? null,
    };
    db.transaction(() => {
      db.prepare(
        "INSERT INTO comments (id,post_id,user_id,text,created_at,parent_id) VALUES (@id,@post_id,@user_id,@text,@created_at,@parent_id)",
      ).run(c);
      feed.attachComment(c, req.body?.fileId);
    })();
    const recipient = parent?.user_id ?? p.author_id;
    if (feed.canReadComment(recipient, c.id)) createNotification(
      recipient,
      req.user.id,
      "comment",
      parent ? "respondeu ao seu comentário." : "comentou na sua publicação.",
      `post:${p.id}:comment:${c.id}`,
    );
    res.status(201).json(c);
  });

  app.patch("/api/posts/:id/comments/:commentId", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const current = db.prepare("SELECT id,text,edited_at,edit_version FROM comments WHERE id=? AND post_id=? AND user_id=? AND deleted_at IS NULL")
      .get(req.params.commentId, req.params.id, req.user.id);
    if (!current) return res.status(404).json({ error: "Comentário não encontrado." });
    const nextText = text(req.body?.text, "Comentário", 2000, { required: true });
    const { editVersion } = req.body;
    if (!Number.isSafeInteger(editVersion) || editVersion < 0) throw invalid("Versão do comentário inválida.");
    const conflict = () => res.status(409).json({
      code: "COMMENT_EDIT_CONFLICT", error: "O comentário mudou em outra aba. Confira a versão atual antes de salvar.",
    });
    if (current.edit_version !== editVersion) return conflict();
    if (current.text === nextText) return res.json({
      id: current.id, text: current.text, editedAt: current.edited_at, editVersion,
    });
    const editedAt = now();
    const saved = db.prepare(`UPDATE comments SET text=?,edited_at=?,edit_version=edit_version+1
      WHERE id=? AND post_id=? AND user_id=? AND edit_version=? AND deleted_at IS NULL`)
      .run(nextText, editedAt, current.id, req.params.id, req.user.id, editVersion);
    if (!saved.changes) return conflict();
    return res.json({ id: current.id, text: nextText, editedAt, editVersion: editVersion + 1 });
  });

  app.delete("/api/posts/:id/comments/:commentId", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const post = feed.find(req.user.id, req.params.id);
    if (!post)
      return res.status(404).json({ error: "Publicação não encontrada." });
    const result = db.prepare(`UPDATE comments SET text='',edited_at=NULL,deleted_at=COALESCE(deleted_at,?)
      WHERE id=? AND post_id=? AND user_id=?`).run(now(), req.params.commentId, req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Comentário não encontrado." });
    return res.status(204).end();
  });

  installReports(app, { db, vault, auth, canViewPost, getUser, text, invalid, id, now });
  return { readProfilePin, readPostDraft: drafts.read, readBookmarkCollections: bookmarkCollections.list };
}
