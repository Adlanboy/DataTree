import { protectFilters } from "./security/feed-fields.js";
import { minorStatus, protectedContactPolicy } from "./security/minors.js";
import { commentVisibility, foldTerm, migrateFeed, mutual, postVisibility, topic, topicsIn, unblocked } from "./feed-schema.js";
export { commentVisibility, postVisibility };

const day = 86400000;
const missing = () => Object.assign(new Error("Publicação indisponível."), { status: 400 });

export function installFeed(app, { db, auth, invalid, now, text, canAccessFile, serializeFile, createNotification, vault }) {
  migrateFeed(db);
  const terms = protectFilters(db, vault);
  const minor=minorStatus(db);
  const protectedContact = protectedContactPolicy(db,minor);
  const contactAllowed = (a,b) => protectedContact(a,b) !== false;
  const args = (viewer, extra) => ({ viewer, now: now(), ...extra });
  const visible = db.prepare(`SELECT p.* FROM posts p JOIN users u ON p.author_id=u.id
    WHERE p.id=@post AND ${postVisibility}`);
  const find = (viewer, post) => visible.get(args(viewer, { post }));
  const visibleCount = db.prepare(`SELECT count(*) n FROM posts p JOIN users u ON p.author_id=u.id
    WHERE p.author_id=@author AND ${postVisibility}
    AND (p.story_until IS NULL OR p.highlight=1) AND (p.publish_at IS NULL OR p.publish_at<=@now)`);
  const image = db.prepare("SELECT * FROM files WHERE id=?");
  const tags = db.prepare("INSERT OR IGNORE INTO post_topics(post_id,topic) VALUES (?,?)");
  const mention = db.prepare("SELECT id FROM users WHERE username=?");
  function index(post, previous = "", actor = post.author_id) {
    db.prepare("DELETE FROM post_topics WHERE post_id=?").run(post.id);
    for (const tag of topicsIn(post.content)) tags.run(post.id, tag);
    if (post.publish_at && post.publish_at > now()) return;
    const mentions = (s) => new Set(Array.from(s.matchAll(/(?:^|[^\w.])@([\w.-]{2,40})(?![\w.-])/g),
      (part) => part[1].toLowerCase().replace(/\.$/, "")).slice(0, 10));
    const old = mentions(previous);
    for (const username of mentions(post.content)) {
      if (old.has(username)) continue;
      const other = mention.get(username);
      if (other && find(other.id, post.id))
        createNotification(other.id, actor, "comment", "mencionou você em uma publicação.", `post:${post.id}`);
    }
  }

  function ownImage(viewer, id) {
    const file = typeof id === "string" && image.get(id);
    if (!file || file.owner_id !== viewer || !file.mime_type.startsWith("image/"))
      throw invalid("Escolha uma imagem de sua biblioteca.");
    return file;
  }

  const validateList = (value, max) => {
    if (!Array.isArray(value) || value.length > max) throw invalid(`Escolha até ${max} itens.`);
    return value;
  };

  function save(post, file, body) {
    const audience = body.audience ?? "profile";
    if (!["profile","friends","close"].includes(audience)) throw invalid("Público inválido.");
    const place = text(body.place ?? "", "Lugar", 100);
    if (place && minor(post.author_id)) throw invalid("A marcação de lugar está desativada para esta conta.");
    for (const value of [body.story, body.sensitive]) {
      if (value !== undefined && typeof value !== "boolean") throw invalid("Opção de publicação inválida.");
    }
    const publishAt = body.publishAt ?? null;
    const time = Date.parse(post.created_at);
    if (publishAt !== null && (typeof publishAt !== "string" || !Number.isFinite(Date.parse(publishAt))
      || publishAt !== new Date(publishAt).toISOString() || Date.parse(publishAt) <= time
      || Date.parse(publishAt) > time + 365 * day))
      throw invalid("Agende para os próximos 365 dias.");
    if (publishAt) post.created_at = publishAt;
    const until = body.story ? new Date(Date.parse(post.created_at) + day).toISOString() : null;
    const quote = body.quoteId ?? null;
    if (quote !== null && (typeof quote !== "string" || !find(post.author_id, quote))) throw missing();
    db.prepare(`INSERT INTO posts (id,author_id,content,file_id,image_alt,created_at,audience,place,publish_at,story_until,sensitive,quote_id)
      VALUES (@id,@author_id,@content,@file_id,@image_alt,@created_at,@audience,@place,@publishAt,@until,@sensitive,@quote)`)
      .run({ ...post, audience, place, publishAt, until, sensitive: Number(!!body.sensitive), quote });
    if (body.images !== undefined) {
      const images = validateList(body.images, 9);
      if (images.length && !file?.mime_type?.startsWith("image/"))
        throw invalid("Selecione uma imagem de capa para o carrossel.");
      const seen = new Set([post.file_id]);
      images.forEach((item, i) => {
        const extra = ownImage(post.author_id, item?.id);
        if (seen.has(extra.id)) throw invalid("Não repita imagens no carrossel.");
        seen.add(extra.id);
        db.prepare("INSERT INTO post_images VALUES (?,?,?,?)").run(post.id, i, extra.id, text(item.alt ?? "", "Descrição", 300));
      });
    }
    if (body.poll !== undefined) {
      const options = validateList(body.poll, 6).map((option) => text(option, "Opção", 100, { required: true }));
      if (options.length < 2 || new Set(options.map((v) => v.toLowerCase())).size !== options.length)
        throw invalid("Inclua de duas a seis opções diferentes.");
      options.forEach((v, i) => db.prepare("INSERT INTO poll_options VALUES (?,?,?)").run(post.id, i, v));
    }
    index({ ...post, publish_at: publishAt });
    if (quote) {
      const original = find(post.author_id, quote);
      if (!publishAt && find(original.author_id, post.id))
        createNotification(original.author_id, post.author_id, "repost", "citou sua publicação.", `post:${post.id}`);
    }
  }

  const pollRead = db.prepare(`SELECT o.position,o.label,COUNT(v.user_id) AS votes,MAX(v.user_id=@viewer) AS selected
    FROM poll_options o LEFT JOIN poll_votes v ON v.post_id=o.post_id AND v.position=o.position
    WHERE o.post_id=@post GROUP BY o.position ORDER BY o.position`);
  const poll = (viewer, post) => pollRead.all({ viewer, post }).map((row) => ({ ...row, selected: !!row.selected }));
  const reach = db.prepare("SELECT COUNT(*) AS n FROM post_visits WHERE post_id=? AND user_id<>?");
  const images = db.prepare("SELECT f.*,i.image_alt FROM post_images i JOIN files f ON f.id=i.file_id WHERE post_id=? ORDER BY position");
  const hidden = db.prepare("SELECT 1 FROM hidden_posts WHERE user_id=? AND post_id=?");
  const collaborator = db.prepare(`SELECT c.user_id AS id,u.username,c.accepted FROM post_collaboration c JOIN users u ON u.id=c.user_id
    WHERE c.post_id=@post AND ${unblocked("c.user_id")}
    AND (u.id=@viewer OR u.public_profile=1 OR EXISTS (SELECT 1 FROM profile_access pa WHERE pa.user_id=u.id AND pa.viewer_id=@viewer))
    AND u.banned_at IS NULL
    AND (u.suspended_until IS NULL OR u.suspended_until<=@now)`);
  function coauthor(post, viewer) {
    const user = collaborator.get(args(viewer, { post: post.id }));
    if (!user || !contactAllowed(post.author_id, user.id) || !find(user.id, post.id)) {
      // Owners must be able to revoke a now-inaccessible collaborator.
      if (viewer === post.author_id && db.prepare("SELECT 1 FROM post_collaboration WHERE post_id=?").get(post.id))
        return { unavailable: true };
      return null;
    }
    return user.accepted || viewer === post.author_id || viewer === user.id ? user : null;
  }

  function details(post, viewer) {
    const mine = post.author_id === viewer;
    const quoted = post.quote_id && find(viewer, post.quote_id);
    return {
      audience: post.audience, sensitive: !!post.sensitive, place: post.place && minor(post.author_id) ? "" : post.place,
      publishAt: post.publish_at, storyUntil: post.story_until, highlight: !!post.highlight,
      collaborator: coauthor(post, viewer),
      quote: quoted ? { id: quoted.id, excerpt: quoted.sensitive ? "Conteúdo sensível" : quoted.content.slice(0, 180) } : null,
      hidden: !!hidden.get(viewer, post.id),
      ...(mine ? { reach: reach.get(post.id, viewer).n } : {}),
      images: images.all(post.id).filter((file) => canAccessFile(viewer, file))
        .map((file) => ({ file: serializeFile(file), alt: file.image_alt })),
      poll: poll(viewer, post.id),
    };
  }

  const noCache = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  const load = (req, res, next) => {
    req.post = find(req.user.id, req.params.id);
    if (!req.post) return res.status(404).json({ error: "Publicação não encontrada." });
    next();
  };
  const guard = [auth, noCache, load];

  app.put("/api/posts/:id/vote", ...guard, (req, res) => {
    const position = req.body?.position;
    if (!Number.isInteger(position) || position < 0 || position >= 6 || !db.prepare(
      "SELECT 1 FROM poll_options WHERE post_id=? AND position=?").get(req.post.id, position)) throw invalid("Opção inválida.");
    db.prepare(`INSERT INTO poll_votes VALUES (?,?,?) ON CONFLICT(post_id,user_id)
      DO UPDATE SET position=excluded.position`).run(req.post.id, position, req.user.id);
    res.json(poll(req.user.id, req.post.id));
  });
  app.put("/api/posts/:id/view", ...guard, (req, res) => {
    db.prepare(`INSERT INTO post_visits VALUES (?,?,?) ON CONFLICT(post_id,user_id)
      DO UPDATE SET viewed_at=excluded.viewed_at`).run(req.post.id, req.user.id, now());
    res.status(204).end();
  });
  app.delete("/api/me/post-history", auth, noCache, (req, res) => {
    db.prepare("DELETE FROM post_visits WHERE user_id=?").run(req.user.id);
    res.status(204).end();
  });
  app.put("/api/posts/:id/hidden", ...guard, (req, res) => {
    db.prepare("INSERT OR IGNORE INTO hidden_posts VALUES (?,?)").run(req.user.id, req.post.id);
    res.status(204).end();
  });
  app.delete("/api/posts/:id/hidden", ...guard, (req, res) => {
    db.prepare("DELETE FROM hidden_posts WHERE user_id=? AND post_id=?").run(req.user.id, req.post.id);
    res.status(204).end();
  });
  app.put("/api/posts/:id/highlight", ...guard, (req, res) => {
    if (req.user.id !== req.post.author_id || !req.post.story_until) throw missing();
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") throw invalid("Destaque inválido.");
    db.prepare("UPDATE posts SET highlight=? WHERE id=?").run(Number(enabled), req.post.id);
    res.json({ highlight: enabled });
  });

  const friend = db.prepare(`SELECT u.id,u.username FROM users u WHERE u.username=@name AND ${mutual("u.id")}
    AND ${unblocked("u.id")} AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)`);
  function getFriend(viewer, value) {
    const name = text(value, "Usuário", 64, { required: true }).replace(/^@/, "").toLowerCase();
    const person = friend.get(args(viewer, { name }));
    if (!person) throw invalid("Escolha alguém com quem você já tem uma amizade mútua.");
    return person;
  }

  app.put("/api/posts/:id/collaboration", ...guard, (req, res) => {
    const { post, user } = req;
    if (user.id === post.author_id) {
      const person = getFriend(user.id, req.body?.username);
      if (!find(person.id, post.id)) throw invalid("O colaborador precisa ter acesso à publicação.");
      if (!db.prepare("INSERT OR IGNORE INTO post_collaboration(post_id,user_id) VALUES (?,?)")
        .run(post.id, person.id).changes) throw invalid("Remova o convite anterior primeiro.");
      createNotification(person.id, user.id, "comment", "convidou você para editar uma publicação.", `post:${post.id}`);
    } else {
      if (req.body?.accept !== true || !contactAllowed(post.author_id,user.id) ||
          !db.prepare("UPDATE post_collaboration SET accepted=1 WHERE user_id=? AND post_id=?")
        .run(user.id, post.id).changes) throw missing();
    }
    res.json(coauthor(post, user.id));
  });
  app.delete("/api/posts/:id/collaboration", ...guard, (req, res) => {
    if (!db.prepare("DELETE FROM post_collaboration WHERE post_id=? AND (user_id=? OR ?=?)")
      .run(req.post.id, req.user.id, req.user.id, req.post.author_id).changes) throw missing();
    res.status(204).end();
  });

  app.get("/api/feed/preferences", auth, noCache, (req, res) => {
    const friends = db.prepare(`SELECT u.id,u.username FROM close_friends c JOIN users u ON u.id=c.user_id
      WHERE c.owner_id=@viewer AND ${unblocked("u.id")} AND ${mutual("u.id")} ORDER BY u.username`).all(args(req.user.id));
    const interests = db.prepare("SELECT topic FROM feed_interests WHERE user_id=? ORDER BY topic").all(req.user.id).map((row) => row.topic);
    const trending = db.prepare(`SELECT t.topic,COUNT(*) AS count FROM post_topics t JOIN posts p ON t.post_id=p.id
      JOIN users u ON u.id=p.author_id
      WHERE ${postVisibility} AND p.created_at BETWEEN @since AND @now AND p.story_until IS NULL AND p.sensitive=0
        AND NOT EXISTS (SELECT 1 FROM feed_mutes m WHERE m.owner_id=@viewer AND m.target_id=p.author_id)
        AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=@viewer AND h.post_id=p.id)
      GROUP BY t.topic ORDER BY count DESC,t.topic LIMIT 10`).all(args(req.user.id, { since: new Date(Date.now() - 7 * day).toISOString() }));
    res.json({ friends, interests, trending });
  });
  app.put("/api/feed/friends", auth, noCache, (req, res) => {
    const person = getFriend(req.user.id, req.body?.username);
    db.prepare("INSERT OR IGNORE INTO close_friends VALUES (?,?)").run(req.user.id, person.id);
    res.json(person);
  });
  app.delete("/api/feed/friends/:id", auth, noCache, (req, res) => {
    db.prepare("DELETE FROM close_friends WHERE owner_id=? AND user_id=?").run(req.user.id, req.params.id);
    res.status(204).end();
  });
  app.put("/api/feed/interests", auth, noCache, (req, res) => {
    const interests = validateList(req.body?.topics, 20).map((entry) => {
      const tag = text(entry, "Assunto", 41).normalize("NFC").replace(/^#/, "").toLowerCase();
      if (!topic.test(tag)) throw invalid("Use apenas letras, números ou sublinhado no assunto.");
      return tag;
    });
    db.transaction(() => {
      db.prepare("DELETE FROM feed_interests WHERE user_id=?").run(req.user.id);
      const add = db.prepare("INSERT OR IGNORE INTO feed_interests VALUES (?,?)");
      for (const tag of interests) add.run(req.user.id, tag);
    })();
    res.status(204).end();
  });

  const restricted = db.prepare("SELECT 1 FROM feed_restrictions WHERE owner_id=? AND target_id=?");
  const listRestricted = db.prepare(`SELECT u.id,CASE WHEN u.public_profile=1 AND ${unblocked("u.id")}
    AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now) THEN u.username END AS username
    FROM feed_restrictions fr JOIN users u ON u.id=fr.target_id WHERE fr.owner_id=@viewer
    ORDER BY username,u.id`);
  app.get("/api/me/feed-filters", auth, noCache, (req, res) => {
    res.json({ terms: terms.read(req.user.id), restricted: listRestricted.all(args(req.user.id)) });
  });
  app.put("/api/me/feed-filters", auth, noCache, (req, res) => {
    const filters = validateList(req.body?.terms, 30).map((entry) => {
      const term = foldTerm(text(entry, "Termo", 80, { required: true }));
      if (term.length < 2 || term.length > 80 || /[\r\n]/.test(term)) throw invalid("Use termos de 2 a 80 caracteres.");
      return term;
    });
    res.json({ terms: terms.replace(req.user.id, filters) });
  });
  app.put("/api/me/feed-restrictions", auth, noCache, (req, res) => {
    const name = text(req.body?.username, "Usuário", 31, { required: true }).replace(/^@/, "").toLowerCase();
    const target = db.prepare(`SELECT u.id FROM users u WHERE u.username=@name AND u.id<>@viewer AND ${unblocked("u.id")}
      AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)
      AND (u.public_profile=1 OR EXISTS (SELECT 1 FROM comments c JOIN posts p ON p.id=c.post_id
        WHERE c.user_id=u.id AND p.author_id=@viewer AND c.deleted_at IS NULL))`).get(args(req.user.id, { name }));
    if (!target) throw invalid("Perfil indisponível para restrição.");
    db.prepare("INSERT OR IGNORE INTO feed_restrictions VALUES (?,?)").run(req.user.id, target.id);
    res.json(listRestricted.all(args(req.user.id)));
  });
  app.delete("/api/me/feed-restrictions/:id", auth, noCache, (req, res) => {
    db.prepare("DELETE FROM feed_restrictions WHERE owner_id=? AND target_id=?").run(req.user.id, req.params.id);
    res.json(listRestricted.all(args(req.user.id)));
  });
  const commentPath = "/api/posts/:id/comments/:commentId";
  const commentGuard = [...guard, (req, res, next) => {
    const comment = db.prepare(`SELECT id,parent_id FROM comments WHERE id=@id AND post_id=@post AND deleted_at IS NULL
      AND ${commentVisibility("comments")}`).get(args(req.user.id, { id: req.params.commentId, post: req.post.id }));
    if (!comment) return res.status(404).json({ error: "Comentário não encontrado." });
    req.comment = comment;
    next();
  }];
  for (const method of ["put", "delete"]) {
    app[method](commentPath + "/like", ...commentGuard, (req, res) => {
      db.prepare(method === "put" ? "INSERT OR IGNORE INTO comment_likes VALUES (?,?)"
        : "DELETE FROM comment_likes WHERE comment_id=? AND user_id=?").run(req.comment.id, req.user.id);
      res.status(204).end();
    });
    app[method](commentPath + "/pin", ...commentGuard, (req, res) => {
      if (req.comment.parent_id || req.post.author_id !== req.user.id) throw missing();
      db.prepare(method === "put" ? "INSERT OR REPLACE INTO comment_pins VALUES (?,?)"
        : "DELETE FROM comment_pins WHERE post_id=? AND comment_id=?").run(req.post.id, req.comment.id);
      res.status(204).end();
    });
  }

  function attachComment(comment, fileId) {
    if (fileId != null) {
      ownImage(comment.user_id, fileId);
      db.prepare("INSERT INTO comment_images VALUES (?,?)").run(comment.id, fileId);
    }
  }
  function commentDetails(row, viewer) {
    const file = row.file_id ? image.get(row.file_id) : null;
    return { likes: row.likes, liked: !!row.liked, pinned: !!row.pinned,
      file: file && canAccessFile(viewer, file) ? serializeFile(file) : null };
  }
  return {
    find, details, save, index, attachComment, commentDetails, readFilters: terms.read,
    restricted: (owner, actor) => !!restricted.get(owner, actor) || !contactAllowed(owner, actor),
    canReadComment: (viewer, id) => !!db.prepare(`SELECT 1 FROM comments WHERE id=@id AND deleted_at IS NULL
      AND ${commentVisibility("comments")}`).get({ viewer, id }),
    count: (author, viewer) => visibleCount.get(args(viewer, { author })).n,
    mayEdit: (post, viewer) => {
      if (post.author_id === viewer) return true;
      const person = coauthor(post, viewer);
      return person?.id === viewer && !!person.accepted;
    },
  };
}

// A finite set of query plans. The user-supplied topic is always a bound
// parameter, never a SQL fragment or a key for the statement cache.
export function createTimeline(db, { now, invalid, limit }) {
  const plans = new Map();
  const normal = "(p.publish_at IS NULL OR p.publish_at<=@now) AND p.story_until IS NULL";
  const filters = {
    community: normal,
    following: `${normal} AND (p.author_id=@viewer OR EXISTS (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=p.author_id))`,
    interests: `${normal} AND EXISTS (SELECT 1 FROM post_topics t JOIN feed_interests i ON t.topic=i.topic
      WHERE t.post_id=p.id AND i.user_id=@viewer)`,
    tag: `${normal} AND EXISTS (SELECT 1 FROM post_topics t WHERE t.post_id=p.id AND t.topic=@tag)`,
    stories: "p.story_until>@now AND p.created_at<=@now",
    highlights: "p.highlight=1 AND p.story_until IS NOT NULL AND p.created_at<=@now",
    archive: "p.author_id=@viewer AND p.story_until IS NOT NULL AND p.created_at<=@now",
    scheduled: "p.author_id=@viewer AND p.publish_at>@now",
    history: "visits.viewed_at IS NOT NULL",
    hidden: "h.post_id IS NOT NULL",
  };
  return function getTimeline(viewer, requested, before, headOnly) {
    if (typeof requested !== "string") throw invalid("Tipo de feed inválido.");
    const scope = requested.startsWith("#") ? "tag" : requested;
    const tag = requested.slice(1).normalize("NFC").toLowerCase();
    if (!Object.hasOwn(filters, scope) || (scope === "tag" && (!requested.startsWith("#") || !topic.test(tag))))
      throw invalid("Tipo de feed inválido.");
    const key = `${scope}:${!!before}:${headOnly}`;
    if (!plans.has(key)) {
      const personal = ["hidden","history","archive","scheduled"].includes(scope);
      const timestamp = scope === "history" ? "visits.viewed_at" : scope !== "community" ? "p.created_at"
        : `COALESCE((SELECT MAX(r.created_at) FROM reposts r
          JOIN users ru ON ru.id=r.user_id WHERE r.post_id=p.id
          AND (ru.public_profile=1 OR ru.id=@viewer) AND ${unblocked("r.user_id")}
          AND r.user_id NOT IN (SELECT target_id FROM muted)
          AND ru.banned_at IS NULL AND (ru.suspended_until IS NULL OR ru.suspended_until<=@now)),p.created_at)`;
      plans.set(key, db.prepare(`
        WITH muted AS (SELECT target_id FROM feed_mutes WHERE owner_id=@viewer), timeline AS (
          SELECT p.*, ${timestamp} AS timeline_at FROM posts p JOIN users u ON u.id=p.author_id
          LEFT JOIN hidden_posts h ON h.post_id=p.id AND h.user_id=@viewer
          ${scope === "history" ? "JOIN post_visits visits ON visits.post_id=p.id AND visits.user_id=@viewer" : ""}
          WHERE ${postVisibility} AND ${filters[scope]}
          ${personal ? "" : "AND h.post_id IS NULL AND p.author_id NOT IN (SELECT target_id FROM muted)"}
        )
        SELECT ${headOnly ? "id,timeline_at" : "*"} FROM timeline
        ${before ? "WHERE (timeline_at,id) < (@beforeAt,@beforeId)" : ""}
        ORDER BY timeline_at DESC,id DESC LIMIT ${headOnly ? 1 : limit + 1}
      `));
    }
    return plans.get(key).all({ viewer, now: now(), tag, ...(before ? { beforeAt: before[0], beforeId: before[1] } : {}) });
  };
}
