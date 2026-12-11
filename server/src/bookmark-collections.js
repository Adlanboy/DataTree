const maxCollections = 40;

export function installBookmarkCollections(app, { db, auth, text, id }) {
  db.exec(`CREATE TABLE IF NOT EXISTS bookmark_collections (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    PRIMARY KEY(owner_id,id),
    UNIQUE(owner_id,name_key)
  );
  CREATE TABLE IF NOT EXISTS bookmark_membership (
    owner_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    PRIMARY KEY(owner_id,post_id),
    FOREIGN KEY(owner_id,post_id) REFERENCES bookmarks(user_id,post_id) ON DELETE CASCADE,
    FOREIGN KEY(owner_id,collection_id) REFERENCES bookmark_collections(owner_id,id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_bookmark_membership_collection ON bookmark_membership(owner_id,collection_id);`);

  const list = db.prepare("SELECT id,name FROM bookmark_collections WHERE owner_id=? ORDER BY name_key,id");
  const own = db.prepare("SELECT id,name FROM bookmark_collections WHERE owner_id=? AND id=?");
  const named = db.prepare("SELECT id FROM bookmark_collections WHERE owner_id=? AND name_key=?");
  const total = db.prepare("SELECT COUNT(*) AS count FROM bookmark_collections WHERE owner_id=?");
  const add = db.prepare("INSERT INTO bookmark_collections(owner_id,id,name,name_key) VALUES (?,?,?,?)");
  const rename = db.prepare("UPDATE bookmark_collections SET name=?,name_key=? WHERE owner_id=? AND id=?");
  const remove = db.prepare("DELETE FROM bookmark_collections WHERE owner_id=? AND id=?");
  const saved = db.prepare("SELECT 1 FROM bookmarks WHERE user_id=? AND post_id=?");
  const move = db.prepare(`INSERT INTO bookmark_membership(owner_id,post_id,collection_id) VALUES (?,?,?)
    ON CONFLICT(owner_id,post_id) DO UPDATE SET collection_id=excluded.collection_id`);
  const clear = db.prepare("DELETE FROM bookmark_membership WHERE owner_id=? AND post_id=?");
  const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  const missing = (res) => res.status(404).json({ error: "Coleção não encontrada." });
  const conflict = (res) => res.status(409).json({ error: "Já existe uma coleção com esse nome." });

  function fields(body) {
    const name = text(body?.name, "Nome da coleção", 42, { required: true }).replace(/\s+/g, " ");
    const key = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase() || name;
    return { name, key };
  }
  const create = db.transaction((owner, name, key) => {
    if (named.get(owner, key)) return { duplicate: true };
    if (total.get(owner).count >= maxCollections) return { full: true };
    const entry = { id: id(), name };
    add.run(owner, entry.id, name, key);
    return { entry };
  });
  const update = db.transaction((owner, target, name, key) => {
    if (!own.get(owner, target)) return null;
    const existing = named.get(owner, key);
    if (existing && existing.id !== target) return { duplicate: true };
    rename.run(name, key, owner, target);
    return { entry: { id: target, name } };
  });
  const assign = db.transaction((owner, post, collection) => {
    if (!saved.get(owner, post)) return "post";
    if (collection === null) clear.run(owner, post);
    else {
      if (!own.get(owner, collection)) return "collection";
      move.run(owner, post, collection);
    }
    return null;
  });
  app.get("/api/bookmark-collections", noStore, auth, (req, res) => res.json(list.all(req.user.id)));
  app.post("/api/bookmark-collections", noStore, auth, (req, res) => {
    const { name, key } = fields(req.body);
    const result = create(req.user.id, name, key);
    if (result.duplicate) return conflict(res);
    if (result.full) return res.status(409).json({ error: "Você já tem 40 coleções." });
    return res.status(201).json(result.entry);
  });
  app.patch("/api/bookmark-collections/:id", noStore, auth, (req, res) => {
    const { name, key } = fields(req.body);
    const result = update(req.user.id, req.params.id, name, key);
    if (!result) return missing(res);
    if (result.duplicate) return conflict(res);
    return res.json(result.entry);
  });
  app.delete("/api/bookmark-collections/:id", noStore, auth, (req, res) => {
    if (!remove.run(req.user.id, req.params.id).changes) return missing(res);
    return res.status(204).end();
  });
  app.put("/api/bookmarks/:postId/collection", noStore, auth, (req, res) => {
    const collectionId = req.body?.collectionId;
    if (collectionId !== null && (typeof collectionId !== "string" || !/^[a-f0-9-]{36}$/.test(collectionId)))
      return res.status(400).json({ error: "Escolha uma coleção válida ou deixe sem coleção." });
    const error = assign(req.user.id, req.params.postId, collectionId);
    if (error === "post") return res.status(404).json({ error: "Publicação não está nos seus salvos." });
    if (error) return missing(res);
    return res.json({ collectionId });
  });

  return { owns: (owner, collection) => !!own.get(owner, collection) };
}
