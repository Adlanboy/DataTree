const pageSize = 40;
const cursorPattern = /^[a-zA-Z0-9_-]{1,128}$/;

export function installMessagePages(app, { db, auth, getUser, invalid, now, serializeMessage, onRead, revision }) {
  // With the participants fixed, this index is ordered by insertion (rowid).
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(sender_id,receiver_id) WHERE read_at IS NULL");
  const cursor = db.prepare(`SELECT rowid AS position FROM messages WHERE id=?
    AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
  const scans = Object.fromEntries(["latest", "before", "after"].map((mode) => [
    mode, db.prepare(`SELECT rowid AS position,messages.* FROM messages INDEXED BY idx_messages_history_pair
      WHERE sender_id=? AND receiver_id=? ${mode === "before" ? "AND rowid < ?" : mode === "after" ? "AND rowid > ?" : ""}
      ORDER BY rowid ${mode === "after" ? "ASC" : "DESC"} LIMIT ?`),
  ]));
  const readIncoming = db.prepare("UPDATE messages SET read_at=? WHERE sender_id=? AND receiver_id=? AND read_at IS NULL");
  const readPage = db.transaction((me, other, mode, anchor) => {
    const args = anchor ? [anchor.position, pageSize + 1] : [pageSize + 1];
    const didRead = mode !== "before" && readIncoming.run(now(), other, me).changes > 0;
    const rows = scans[mode].all(me, other, ...args);
    if (me !== other) rows.push(...scans[mode].all(other, me, ...args));
    rows.sort((a, b) => mode === "after" ? a.position - b.position : b.position - a.position);
    const page = rows.slice(0, pageSize);
    const next = rows.length > pageSize ? page.at(-1).id : null;
    if (mode !== "after") page.reverse();
    return { page, next, didRead };
  });

  app.get("/api/messages/:userId", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const me = req.user.id;
    const other = getUser(req.params.userId);
    if (!other) return res.status(404).json({ error: "Usuário não encontrado." });
    const { before, after } = req.query;
    const mode = before !== undefined ? "before" : after !== undefined ? "after" : "latest";
    const value = before ?? after;
    let anchor;
    if (mode !== "latest") {
      if ((before !== undefined && after !== undefined) || typeof value !== "string" ||
          !cursorPattern.test(value) || !(anchor = cursor.get(value, me, other.id, other.id, me))) {
        throw invalid("Página do histórico inválida.");
      }
    }
    const { page, next, didRead } = readPage(me, other.id, mode, anchor);
    if (didRead) {
      res.set("X-Messages-Read", "1");
      onRead?.(me,other.id);
    }
    if (next) res.set("X-Next-Cursor", next);
    if (page.length) res.set("X-Latest-Cursor", page.at(-1).id);
    res.set("X-Chat-Revision", revision(me,other.id));
    res.json(page.map(({ position, ...row }) => serializeMessage(row,me)));
  });
}
