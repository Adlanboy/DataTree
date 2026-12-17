import path from "node:path";

const pageSize = 20;
const normalize = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const downloadPath = (id) => `/api/messages/attachments/${encodeURIComponent(id)}/download`;
const previewPath = (id) => `/api/messages/attachments/${encodeURIComponent(id)}/preview`;
const rasterTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const audioTypes = new Set(["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav", "audio/wave", "audio/x-wav",
  "audio/ogg", "audio/webm", "audio/flac", "audio/x-flac"]);
const videoTypes = new Set(["video/webm","video/mp4","video/quicktime"]);
const canPreview = (file) => file.size_bytes <= 10 * 1024 * 1024 &&
  (rasterTypes.has(file.mime_type) || audioTypes.has(file.mime_type) || videoTypes.has(file.mime_type));
const previewMetadata = (file, messageId) => canPreview(file) ? {
  previewUrl: previewPath(messageId),
  ...(videoTypes.has(file.mime_type) ? {previewKind:"video"} : {}),
  ...(audioTypes.has(file.mime_type) ? { previewKind: "audio" } : {}),
} : {};

export function installMessageAttachments(app, { db, auth, uploadDir, liveEvents, getUser, text, invalid, onRevoke }) {
  db.exec(`CREATE TABLE IF NOT EXISTS message_attachments (
    message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    file_id TEXT REFERENCES files(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_message_attachment_file ON message_attachments(file_id)
    WHERE file_id IS NOT NULL;`);
  const ownFile = db.prepare("SELECT id FROM files WHERE id=? AND owner_id=?");
  const attach = db.prepare("INSERT INTO message_attachments(message_id,file_id) VALUES (?,?)");
  const metadata = db.prepare(`SELECT f.original_name,f.size_bytes,f.mime_type
    FROM message_attachments a JOIN messages m ON m.id=a.message_id
    LEFT JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id WHERE a.message_id=?`);
  const privateFile = db.prepare(`SELECT f.original_name,f.stored_name,f.mime_type,f.size_bytes
    FROM message_attachments a JOIN messages m ON m.id=a.message_id
    JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id
    WHERE m.id=? AND (m.sender_id=? OR m.receiver_id=?)
    AND m.deleted_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    AND NOT EXISTS (SELECT 1 FROM chat_marks k WHERE k.message_id=m.id AND k.owner_id=? AND k.hidden=1)
    AND (m.sender_id=? OR NOT EXISTS (SELECT 1 FROM message_blocks b WHERE
      (b.blocker_id=m.sender_id AND b.blocked_id=m.receiver_id) OR (b.blocker_id=m.receiver_id AND b.blocked_id=m.sender_id)))`);
  const sent = db.prepare(`SELECT m.receiver_id FROM message_attachments a JOIN messages m ON m.id=a.message_id
    WHERE a.message_id=? AND m.sender_id=?`);
  const revoke = db.prepare("UPDATE message_attachments SET file_id=NULL WHERE message_id=? AND file_id IS NOT NULL");
  const missing = (res) => res.status(404).type("json").json({ error: "Anexo indisponível nesta conversa." });
  const noStore = (_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    next();
  };

  db.function("chat_attachment_name", { deterministic: true }, normalize);
  const position = db.prepare(`SELECT rowid AS position FROM messages WHERE id=?
    AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
  const scan = db.prepare(`SELECT m.rowid AS position,m.id,m.sender_id,m.created_at,f.original_name,f.size_bytes,f.mime_type
    FROM messages m INDEXED BY idx_messages_history_pair
    JOIN message_attachments a ON a.message_id=m.id
    JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id
    WHERE m.sender_id=? AND m.receiver_id=? AND m.rowid < ?
    AND m.deleted_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    AND NOT EXISTS (SELECT 1 FROM chat_marks k WHERE k.message_id=m.id AND k.owner_id=? AND k.hidden=1)
    AND (?='' OR instr(chat_attachment_name(f.original_name),?)>0)
    AND (?='all' OR f.mime_type GLOB ?)
    ORDER BY m.rowid DESC LIMIT ?`);
  app.post("/api/messages/:userId/attachments/list", noStore, auth, (req, res) => {
    const me = req.user.id;
    const other = getUser(req.params.userId);
    if (!other) return res.status(404).json({ error: "Usuário não encontrado." });
    const { query = "", direction = "all", kind = "all", before } = req.body || {};
    if (!["all", "sent", "received"].includes(direction)) throw invalid("Filtro de anexos inválido.");
    if (!["all", "images", "audio"].includes(kind)) throw invalid("Tipo de anexo inválido.");
    const needle = normalize(text(query, "Nome do arquivo", 96));
    let boundary = Number.MAX_SAFE_INTEGER;
    if (before !== undefined) {
      const anchor = typeof before === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(before)
        && position.get(before, me, other.id, other.id, me);
      if (!anchor) throw invalid("Página de anexos inválida.");
      boundary = anchor.position;
    }
    const args = [boundary, me, needle, needle, kind, kind === "audio" ? "audio/*" : "image/*", pageSize + 1];
    const rows = direction === "received" ? [] : scan.all(me, other.id, ...args);
    if (direction === "received" || (direction === "all" && me !== other.id))
      rows.push(...scan.all(other.id, me, ...args));
    rows.sort((a, b) => b.position - a.position);
    const page = rows.slice(0, pageSize);
    res.json({
      files: page.map((row) => ({
        messageId: row.id, name: row.original_name, size: row.size_bytes, createdAt: row.created_at,
        sent: row.sender_id === me, downloadUrl: downloadPath(row.id),
        ...previewMetadata(row, row.id),
      })),
      nextCursor: rows.length > pageSize ? page.at(-1).id : null,
    });
  });

  function serveFile(req, res, next, preview) {
    const file = privateFile.get(req.params.id, req.user.id, req.user.id, req.user.id, req.user.id);
    if (!file || path.basename(file.stored_name) !== file.stored_name ||
        path.win32.basename(file.stored_name) !== file.stored_name) return missing(res);
    const options = { root: uploadDir, cacheControl: false };
    const done = (error) => {
      if (!error) return;
      if (!res.headersSent && (error.code === "ENOENT" || error.status === 404)) return missing(res);
      next(error);
    };
    if (preview) {
      if (!canPreview(file)) return res.status(415).json({ error: "Este arquivo não tem prévia. Use a opção de baixar." });
      return res.type(file.mime_type).sendFile(file.stored_name, options, done);
    }
    return res.type("application/octet-stream").download(file.stored_name, file.original_name, options, done);
  }
  app.get("/api/messages/attachments/:id/download", noStore, auth, (req, res, next) => serveFile(req, res, next, false));
  app.get("/api/messages/attachments/:id/preview", noStore, auth, (req, res, next) => serveFile(req, res, next, true));

  app.delete("/api/messages/attachments/:id", noStore, auth, (req, res) => {
    const message = sent.get(req.params.id, req.user.id);
    if (!message) return missing(res);
    if (revoke.run(req.params.id).changes) {
      onRevoke(req.user.id,message.receiver_id);
      liveEvents.signal(message.receiver_id, "messages");
    }
    return res.sendStatus(204);
  });

  function withAttachment(message) {
    const file = metadata.get(message.id);
    if (!file) return message;
    return { ...message, attachment: file.original_name ? {
      name: file.original_name,
      size: file.size_bytes,
      downloadUrl: downloadPath(message.id),
      ...previewMetadata(file, message.id),
    } : { unavailable: true } };
  }

  return { owns: (file, owner) => !!ownFile.get(file, owner), add: (message, file) => attach.run(message, file), withAttachment };
}
