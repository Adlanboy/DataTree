export function installProfilePins(app, { db, auth }) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_pins (
    owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS profile_pin_removed_post
    AFTER UPDATE OF removed_at ON posts WHEN NEW.removed_at IS NOT NULL
    BEGIN DELETE FROM profile_pins WHERE post_id=NEW.id; END;`);

  const ownPost = db.prepare("SELECT 1 FROM posts WHERE id=? AND author_id=? AND removed_at IS NULL");
  const writePin = db.prepare(`INSERT INTO profile_pins(owner_id,post_id) VALUES (?,?)
    ON CONFLICT(owner_id) DO UPDATE SET post_id=excluded.post_id`);
  const deletePin = db.prepare("DELETE FROM profile_pins WHERE owner_id=? AND post_id=?");
  const readPin = db.prepare("SELECT post_id FROM profile_pins WHERE owner_id=?");
  const read = (owner) => readPin.get(owner)?.post_id ?? null;
  const pin = db.transaction((owner, post) => {
    if (!ownPost.get(post, owner)) return false;
    writePin.run(owner, post);
    return true;
  });
  const unpin = db.transaction((owner, post) => {
    // An old tab cannot clear a different, newer pin.
    deletePin.run(owner, post);
    return read(owner);
  });
  const noStore = (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  };
  app.put("/api/posts/:id/pin", noStore, auth, (req, res) => {
    if (!pin(req.user.id, req.params.id)) return res.status(404).json({ error: "Publicação não encontrada." });
    return res.json({ pinnedPostId: req.params.id });
  });
  app.delete("/api/posts/:id/pin", noStore, auth, (req, res) => {
    return res.json({ pinnedPostId: unpin(req.user.id, req.params.id) });
  });
  return read;
}
