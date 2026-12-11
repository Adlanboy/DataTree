import path from "node:path";

export function installMessageAttachments(app, { db, auth, uploadDir, liveEvents }) {
  db.exec(`CREATE TABLE IF NOT EXISTS message_attachments (
    message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    file_id TEXT REFERENCES files(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_message_attachment_file ON message_attachments(file_id)
    WHERE file_id IS NOT NULL;`);
  const ownFile = db.prepare("SELECT id FROM files WHERE id=? AND owner_id=?");
  const attach = db.prepare("INSERT INTO message_attachments(message_id,file_id) VALUES (?,?)");
  const metadata = db.prepare(`SELECT f.original_name,f.size_bytes
    FROM message_attachments a JOIN messages m ON m.id=a.message_id
    LEFT JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id WHERE a.message_id=?`);
  const privateFile = db.prepare(`SELECT f.original_name,f.stored_name
    FROM message_attachments a JOIN messages m ON m.id=a.message_id
    JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id
    WHERE m.id=? AND (m.sender_id=? OR m.receiver_id=?)`);
  const sent = db.prepare(`SELECT m.receiver_id FROM message_attachments a JOIN messages m ON m.id=a.message_id
    WHERE a.message_id=? AND m.sender_id=?`);
  const revoke = db.prepare("UPDATE message_attachments SET file_id=NULL WHERE message_id=? AND file_id IS NOT NULL");
  const missing = (res) => res.status(404).json({ error: "Anexo indisponível nesta conversa." });
  const noStore = (_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    next();
  };

  app.get("/api/messages/attachments/:id/download", noStore, auth, (req, res, next) => {
    const file = privateFile.get(req.params.id, req.user.id, req.user.id);
    if (!file || path.basename(file.stored_name) !== file.stored_name ||
        path.win32.basename(file.stored_name) !== file.stored_name) return missing(res);
    res.type("application/octet-stream").download(file.stored_name, file.original_name, { root: uploadDir, cacheControl: false }, (error) => {
      if (!error) return;
      if (!res.headersSent && (error.code === "ENOENT" || error.status === 404)) return missing(res);
      next(error);
    });
  });

  app.delete("/api/messages/attachments/:id", noStore, auth, (req, res) => {
    const message = sent.get(req.params.id, req.user.id);
    if (!message) return missing(res);
    if (revoke.run(req.params.id).changes) liveEvents.signal(message.receiver_id, "messages");
    return res.sendStatus(204);
  });

  function withAttachment(message) {
    const file = metadata.get(message.id);
    if (!file) return message;
    return { ...message, attachment: file.original_name ? {
      name: file.original_name,
      size: file.size_bytes,
      downloadUrl: `/api/messages/attachments/${encodeURIComponent(message.id)}/download`,
    } : { unavailable: true } };
  }

  return { owns: (file, owner) => !!ownFile.get(file, owner), add: (message, file) => attach.run(message, file), withAttachment };
}
