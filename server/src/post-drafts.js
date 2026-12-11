const revisionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function installPostDrafts(app, { db, auth, text, id, invalid, now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS post_drafts (
    owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
    revision TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  const findDraft = db.prepare("SELECT content,file_id,revision,updated_at FROM post_drafts WHERE owner_id=?");
  const removeDraft = db.prepare("DELETE FROM post_drafts WHERE owner_id=? AND revision=?");
  function serialize(draft) {
    return draft ? { content: draft.content, fileId: draft.file_id, revision: draft.revision, updatedAt: draft.updated_at } : null;
  }
  const conflict = (res) => res.status(409).json({
    code: "DRAFT_CONFLICT", error: "Este rascunho mudou em outro dispositivo. Confira a versão salva antes de continuar.",
  });
  const headers = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  function validateRevision(revision) {
    if (typeof revision !== "string" || !revisionPattern.test(revision)) throw invalid("Versão do rascunho inválida.");
    return revision;
  }

  app.get("/api/me/post-draft", auth, headers, (req, res) => {
    res.json({ draft: serialize(findDraft.get(req.user.id)) });
  });
  app.put("/api/me/post-draft", auth, headers, (req, res) => {
    const { revision, fileId = null } = req.body || {};
    if (revision !== null) validateRevision(revision);
    const content = text(req.body?.content, "Rascunho", 5000, { trim: false });
    if (!content.trim() && !fileId) throw invalid("Escreva algo ou escolha um arquivo para guardar.");
    if (fileId !== null && (typeof fileId !== "string" ||
        !db.prepare("SELECT 1 FROM files WHERE id=? AND owner_id=?").get(fileId, req.user.id)))
      return res.status(403).json({ error: "Arquivo inválido." });
    const saved = db.transaction(() => {
      const current = findDraft.get(req.user.id);
      if ((current?.revision ?? null) !== revision) return null;
      const row = { content, file_id: fileId, revision: id(), updated_at: now() };
      db.prepare(`INSERT INTO post_drafts(owner_id,content,file_id,revision,updated_at) VALUES (?,?,?,?,?)
        ON CONFLICT(owner_id) DO UPDATE SET content=excluded.content,file_id=excluded.file_id,
          revision=excluded.revision,updated_at=excluded.updated_at`)
        .run(req.user.id, row.content, row.file_id, row.revision, row.updated_at);
      return row;
    })();
    if (!saved) return conflict(res);
    res.json({ draft: serialize(saved) });
  });
  app.delete("/api/me/post-draft/:revision", auth, headers, (req, res) => {
    const revision = validateRevision(req.params.revision);
    if (!removeDraft.run(req.user.id, revision).changes) return conflict(res);
    res.status(204).end();
  });
  // Invoke only in the transaction that inserts the published post.
  function consume(owner, revision) {
    return !!removeDraft.run(owner, validateRevision(revision)).changes;
  }
  return { consume, conflict };
}
