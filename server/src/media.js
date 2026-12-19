import { existsSync } from "node:fs";
import { edgeEligibility } from "./edge.js";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { postVisibility } from "./feed-schema.js";
import { createMediaWorker } from "./media-worker.js";

// The browser's <video> element cannot attach a bearer header to Range requests.
// Keep the bearer on the server. Bind the opaque cookie to a specific file and
// re-run the normal authentication and authorization checks on every seek.
const ticketTTL = 10 * 60_000;
const maximumTickets = 2048;
const streamPath = (id) => "/api/files/" + encodeURIComponent(id) + "/stream";
const missing = (res) => res.status(404).json({ error: "Mídia indisponível." });

export function installMedia(app, { db, auth, canAccessFile, uploadDir, invalid, now, streamReplica }) {
  db.exec(`CREATE TABLE IF NOT EXISTS video_history (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position REAL NOT NULL, watched_at TEXT NOT NULL,
    PRIMARY KEY(file_id,viewer_id)
  );
  CREATE INDEX IF NOT EXISTS idx_video_history ON video_history(viewer_id,watched_at DESC);
  CREATE TABLE IF NOT EXISTS video_settings (
    file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    captions TEXT NOT NULL DEFAULT '', cover_second REAL NOT NULL DEFAULT 0
  );`);

  const tickets = new Map();
  const worker = createMediaWorker(db, uploadDir);
  const lookup = db.prepare("SELECT * FROM files WHERE id=?");
  function authorized(user, id) {
    const file = lookup.get(id);
    return file && canAccessFile(user, file) && path.basename(file.stored_name) === file.stored_name ? file : null;
  }

  db.exec(`CREATE TABLE IF NOT EXISTS video_collections (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, PRIMARY KEY(viewer_id,title,file_id)
  )`);
  const playable = (f) => ({ id: f.id, name: f.original_name, streamable: true });
  app.get("/api/video-collections", auth, (req,res) => {
    const rows = db.prepare(`SELECT f.*,vc.title FROM video_collections vc JOIN files f ON f.id=vc.file_id
      WHERE vc.viewer_id=? ORDER BY vc.title,vc.rowid`).all(req.user.id);
    res.set("Cache-Control","private, no-store").json(rows.filter((r) => canAccessFile(req.user.id,r))
      .map((r) => ({ ...playable(r), collection:r.title })));
  });
  app.put("/api/video-collections/:id", auth, (req,res) => {
    const file = authorized(req.user.id,req.params.id);
    if (!file?.mime_type.startsWith("video/")) return missing(res);
    const title = req.body?.title;
    if (typeof title !== "string" || !title.trim() || title.length > 64 || typeof req.body?.add !== "boolean")
      throw invalid("Use um título de até 64 caracteres.");
    const values = [req.user.id,title.trim(),file.id];
    if (!req.body.add) db.prepare("DELETE FROM video_collections WHERE viewer_id=? AND title=? AND file_id=?").run(...values);
    else {
      if (db.prepare("SELECT count(*) n FROM video_collections WHERE viewer_id=?").get(req.user.id).n >= 500)
        throw invalid("Limite de 500 vídeos nas playlists.");
      db.prepare("INSERT OR IGNORE INTO video_collections(viewer_id,title,file_id) VALUES (?,?,?)").run(...values);
    }
    res.status(204).end();
  });
  app.get("/api/video-suggestions", auth, (req,res) => {
    const rows = db.prepare(`SELECT f.*,u.username,
      (CASE WHEN EXISTS(SELECT 1 FROM post_topics t JOIN feed_interests i ON t.topic=i.topic
        WHERE t.post_id=p.id AND i.user_id=@viewer) THEN 2 ELSE 0 END) +
      (CASE WHEN EXISTS(SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=f.owner_id)
        THEN 1 ELSE 0 END) AS affinity
      FROM posts p JOIN users u ON u.id=p.author_id JOIN files f ON f.id=p.file_id AND f.owner_id=p.author_id
      WHERE ${postVisibility} AND f.mime_type LIKE 'video/%' AND p.story_until IS NULL AND p.sensitive=0
      AND p.author_id<>@viewer AND NOT EXISTS (SELECT 1 FROM video_history WHERE viewer_id=@viewer AND file_id=f.id)
      AND NOT EXISTS (SELECT 1 FROM hidden_posts WHERE user_id=@viewer AND post_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM feed_mutes WHERE owner_id=@viewer AND target_id=p.author_id)
      AND (f.visibility='public' OR (f.visibility='followers' AND EXISTS
        (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=f.owner_id)))
      ORDER BY affinity DESC,p.created_at DESC LIMIT 20`).all({ viewer:req.user.id,now:now() });
    const unique = new Map();
    for (const row of rows) if (canAccessFile(req.user.id,row))
      unique.set(row.id,{ ...playable(row), username: row.username });
    res.set("Cache-Control","private, no-store").json([...unique.values()].slice(0,10));
  });

  const readState = db.prepare(`SELECT position, (SELECT count(*) FROM video_history WHERE file_id=?) AS views
    FROM (SELECT 1) LEFT JOIN video_history ON viewer_id=? AND file_id=?`);
  app.post("/api/files/:id/stream", auth, (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file || !/^(video|audio)\//.test(file.mime_type)) return missing(res);
    const cookie = randomBytes(32).toString("base64url");
    const url = streamPath(file.id);
    for (const [key, entry] of tickets) {
      if (entry.expiry > Date.now() && tickets.size < maximumTickets) break;
      tickets.delete(key);
    }
    tickets.set(cookie, { id: file.id, bearer: req.headers.authorization, expiry: Date.now() + ticketTTL });
    res.cookie("dt_stream", cookie, {
      maxAge: ticketTTL, path: url, sameSite: "strict", httpOnly: true,
      secure: req.secure || process.env.NODE_ENV === "production",
    });
    const video = file.mime_type.startsWith("video/");
    const state = video ? readState.get(file.id, req.user.id, file.id) : {};
    const settings = video && db.prepare("SELECT captions FROM video_settings WHERE file_id=?").get(file.id);
    res.set("Cache-Control", "private, no-store").json({
      url, ...state, captions: Boolean(settings?.captions), owner: file.owner_id === req.user.id,
      compact: video && worker.hasVariant(file.id), cover: video && worker.canRender(file),
    });
  });

  function authenticateStream(req, res, next) {
    res.set({
      "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    const cookie = /(?:^|;\s*)dt_stream=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
    const ticket = tickets.get(cookie);
    if (!ticket || ticket.id !== req.params.id || ticket.expiry <= Date.now()
        || (req.headers["sec-fetch-site"] && !["same-origin", "none"].includes(req.headers["sec-fetch-site"])))
      return missing(res);
    res.locals.streamValid = () => tickets.get(cookie) === ticket && ticket.expiry > Date.now();
    req.headers.authorization = ticket.bearer;
    auth(req, res, next);
  }
  app.get("/api/files/:id/stream", authenticateStream, async (req, res, next) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file) return missing(res);
    const compact = req.query.quality === "360" && worker.hasVariant(file.id);
    const source = compact ? worker.variant(file.id) : file.stored_name;
    if (!compact && !existsSync(path.join(uploadDir,source))) {
      const current = () => res.locals.streamValid() && authorized(req.user.id,file.id)?.stored_name === source;
      if (await streamReplica(req,res,file,current)) return;
      return missing(res);
    }
    if (!compact) edgeEligibility(res,file);
    res.type(compact ? "video/mp4" : file.mime_type);
    res.sendFile(source, { root: uploadDir, cacheControl: false }, (err) => {
      if (!err) return;
      if (!res.headersSent && err.status === 416) {
        return res.set("Content-Range", err.headers?.["Content-Range"] || "bytes */" + file.size_bytes).status(416).end();
      }
      if (!res.headersSent && (err.status === 404 || err.code === "ENOENT")) return missing(res);
      next(err);
    });
  });
  app.get("/api/files/:id/stream/captions", authenticateStream, (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file) return missing(res);
    const data = db.prepare("SELECT captions FROM video_settings WHERE file_id=?").get(file.id);
    if (!data?.captions) return missing(res);
    res.type("text/vtt").send(data.captions);
  });
  app.put("/api/files/:id/captions", auth, (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file?.mime_type.startsWith("video/") || file.owner_id !== req.user.id) return missing(res);
    const captions = req.body?.captions;
    if (typeof captions !== "string" || captions.length > 100_000 || captions &&
        (!/^WEBVTT[ \t]*\r?\n/.test(captions) || !captions.includes("-->") || /[<>]/.test(captions.replaceAll("-->", ""))))
      throw invalid("Selecione legendas WebVTT sem marcação, até 100 mil caracteres.");
    db.prepare(`INSERT INTO video_settings(file_id,captions) VALUES (?,?)
      ON CONFLICT(file_id) DO UPDATE SET captions=excluded.captions`).run(file.id, captions);
    res.status(204).end();
  });

  app.put("/api/files/:id/progress", auth, (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file?.mime_type.startsWith("video/")) return missing(res);
    const position = req.body?.position;
    if (!Number.isFinite(position) || position < 0 || position > 86400) throw invalid("Tempo de vídeo inválido.");
    db.prepare(`INSERT INTO video_history(file_id,viewer_id,position,watched_at) VALUES (?,?,?,?)
      ON CONFLICT(file_id,viewer_id) DO UPDATE SET position=excluded.position,watched_at=excluded.watched_at`)
      .run(file.id, req.user.id, position, now());
    res.status(204).end();
  });
  app.get("/api/video-history", auth, (req, res) => {
    const rows = db.prepare(`SELECT f.*, h.position, h.watched_at FROM video_history h JOIN files f ON f.id=h.file_id
      WHERE h.viewer_id=? ORDER BY h.watched_at DESC LIMIT 50`).all(req.user.id);
    res.set("Cache-Control", "private, no-store").json(rows.filter((f) => canAccessFile(req.user.id, f)).map((f) => ({
      id: f.id, name: f.original_name, position: f.position, watchedAt: f.watched_at, streamable: true,
    })));
  });
  app.delete("/api/video-history", auth, (req, res) => {
    db.prepare("DELETE FROM video_history WHERE viewer_id=?").run(req.user.id);
    res.status(204).end();
  });

  app.get("/api/files/:id/thumbnail", auth, async (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file || !worker.canRender(file)) return missing(res);
    let thumbnail;
    try { thumbnail = await worker.thumbnail(file); }
    catch { return missing(res); }
    if (!thumbnail || !authorized(req.user.id, file.id)) return missing(res);
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" })
      .type("image/jpeg").send(thumbnail);
  });
  app.put("/api/files/:id/cover", auth, (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file?.mime_type.startsWith("video/") || file.owner_id !== req.user.id || !worker.canRender(file)) return missing(res);
    const second = req.body?.second;
    if (!Number.isFinite(second) || second < 0 || second > 86400) throw invalid("Tempo de capa inválido.");
    db.prepare(`INSERT INTO video_settings(file_id,cover_second) VALUES (?,?)
      ON CONFLICT(file_id) DO UPDATE SET cover_second=excluded.cover_second`).run(file.id, second);
    worker.resetCover(file);
    res.status(204).end();
  });
  return worker;
}
