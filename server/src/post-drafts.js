const revisionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function installPostDrafts(app, { db, auth, text, id, invalid, now, vault }) {
  db.exec(`CREATE TABLE IF NOT EXISTS post_drafts (
    owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
    revision TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  const read = protectDrafts(db, vault);
  const findRevision = db.prepare("SELECT revision FROM post_drafts WHERE owner_id=?");
  const removeDraft = db.prepare("DELETE FROM post_drafts WHERE owner_id=? AND revision=?");
  const conflict = (res) => res.status(409).json({
    code: "DRAFT_CONFLICT", error: "Este rascunho mudou em outro dispositivo. Confira a versão salva antes de continuar.",
  });
  const headers = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  function validateRevision(revision) {
    if (typeof revision !== "string" || !revisionPattern.test(revision)) throw invalid("Versão do rascunho inválida.");
    return revision;
  }

  app.get("/api/me/post-draft", auth, headers, (req, res) => {
    res.json({ draft: read(req.user.id) });
  });
  app.put("/api/me/post-draft", auth, headers, (req, res) => {
    const { revision, fileId = null } = req.body || {};
    if (revision !== null) validateRevision(revision);
    const content = text(req.body?.content, "Rascunho", 5000, { trim: false });
    if (!content.trim() && !fileId) throw invalid("Escreva algo ou escolha um arquivo para guardar.");
    const file = typeof fileId === "string" && db.prepare("SELECT mime_type FROM files WHERE id=? AND owner_id=?")
      .get(fileId, req.user.id);
    if (fileId !== null && !file) return res.status(403).json({ error: "Arquivo inválido." });
    const imageAlt = Object.hasOwn(req.body, "imageAlt") ? text(req.body.imageAlt, "Descrição da imagem", 300) : "";
    if (imageAlt && !file?.mime_type?.startsWith("image/")) throw invalid("A descrição precisa de uma imagem anexada.");
    // An unpublished form can have partially filled fields. Keep only the
    // supported shape and validate again at publication time.
    const options = req.body.options ?? {};
    const known = ["audience", "place", "schedule", "story", "sensitive", "images", "choices"];
    if (typeof options !== "object" || Array.isArray(options) || Object.keys(options).some((key) => !known.includes(key))
      || ["audience", "place", "schedule", "choices"].some((key) => key in options && typeof options[key] !== "string")
      || ["story", "sensitive"].some((key) => key in options && typeof options[key] !== "boolean")
      || ("images" in options && (!Array.isArray(options.images) || options.images.length > 9 ||
        options.images.some((item) => typeof item?.id !== "string" || typeof item.alt !== "string")))
      || JSON.stringify(options).length > 12000) throw invalid("Opções de rascunho inválidas.");
    const saved = db.transaction(() => {
      const current = findRevision.get(req.user.id);
      if ((current?.revision ?? null) !== revision) return null;
      const owner=req.user.id, next=id(), updatedAt=now();
      const sealed=sealDraft(vault,owner,next,{content,imageAlt,options});
      db.prepare(`INSERT INTO post_drafts(owner_id,content,file_id,revision,updated_at,sealed)
        VALUES (?,'',?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET
          content='',image_alt='',options='{}',file_id=excluded.file_id,
          revision=excluded.revision,updated_at=excluded.updated_at,sealed=excluded.sealed`)
        .run(owner,fileId,next,updatedAt,sealed);
      return {content,fileId,imageAlt,options,revision:next,updatedAt};
    })();
    if (!saved) return conflict(res);
    res.json({ draft: saved });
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
  return { consume, conflict, read };
}

const context = (owner,revision) => JSON.stringify(["post-draft-v1",owner,revision]);
const sealDraft = (vault,owner,revision,body) => vault.seal(JSON.stringify(body),context(owner,revision));

export function protectDrafts(db,vault) {
  if (!db.prepare("PRAGMA table_info(post_drafts)").all().some((column) => column.name === "image_alt")) {
    db.exec("ALTER TABLE post_drafts ADD COLUMN image_alt TEXT NOT NULL DEFAULT ''");
  }
  if (!db.prepare("PRAGMA table_info(post_drafts)").all().some((column) => column.name === "options"))
    db.exec("ALTER TABLE post_drafts ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
  if (!db.prepare("PRAGMA table_info(post_drafts)").all().some(column=>column.name==="sealed"))
    db.exec("ALTER TABLE post_drafts ADD COLUMN sealed TEXT");
  // Resume upgrades after interruption. Keep only the revision and file relation in clear text.
  const batch=db.prepare("SELECT rowid AS rid,* FROM post_drafts WHERE rowid>=? AND sealed IS NULL ORDER BY rowid LIMIT 64").safeIntegers();
  const write=db.prepare("UPDATE post_drafts SET content='',image_alt='',options='{}',sealed=? WHERE rowid=?");
  const migrate=db.transaction(cursor=>{
    const rows=batch.all(cursor);
    for(const row of rows) {
      const sealed=sealDraft(vault,row.owner_id,row.revision,{
        content:row.content,imageAlt:row.image_alt,options:JSON.parse(row.options)
      });
      write.run(sealed,row.rid);
    }
    const last=rows.at(-1)?.rid;
    return rows.length===64 && last<(1n<<63n)-1n ? last+1n : undefined;
  });
  let cursor=-(1n<<63n);
  do { cursor=migrate.immediate(cursor); } while(cursor!==undefined);

  const find=db.prepare("SELECT file_id,revision,updated_at,sealed FROM post_drafts WHERE owner_id=?");
  return owner=>{
    const row=find.get(owner);
    if(!row) return null;
    const {content,imageAlt,options}=JSON.parse(vault.open(row.sealed,context(owner,row.revision)));
    return {content,imageAlt:row.file_id?imageAlt:"",options,fileId:row.file_id,revision:row.revision,updatedAt:row.updated_at};
  };
}
