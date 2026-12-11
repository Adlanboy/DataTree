const types = ["like", "comment", "repost", "follow", "message"];

export function installNotificationPreferences(app, { db, auth, invalid }) {
  db.exec(`CREATE TABLE IF NOT EXISTS muted_notifications (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type IN ('like','comment','repost','follow','message')),
    PRIMARY KEY(user_id,type)
  )`);
  const listMuted = db.prepare("SELECT type FROM muted_notifications WHERE user_id=?");
  const findMuted = db.prepare("SELECT 1 FROM muted_notifications WHERE user_id=? AND type=?");
  const mute = db.prepare("INSERT OR IGNORE INTO muted_notifications(user_id,type) VALUES (?,?)");
  const unmute = db.prepare("DELETE FROM muted_notifications WHERE user_id=? AND type=?");
  function read(userId) {
    const muted = new Set(listMuted.all(userId).map((row) => row.type));
    return Object.fromEntries(types.map((type) => [type, !muted.has(type)]));
  }
  const save = db.transaction((userId, changes) => {
    for (const [type, enabled] of changes) (enabled ? unmute : mute).run(userId, type);
    return read(userId);
  });
  const noStore = (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  };
  app.get("/api/me/notification-preferences", noStore, auth, (req, res) => {
    res.json(read(req.user.id));
  });
  app.patch("/api/me/notification-preferences", noStore, auth, (req, res) => {
    const changes = Object.entries(req.body || {});
    if (!req.is("application/json") || !changes.length ||
        changes.some(([type, enabled]) => !types.includes(type) || typeof enabled !== "boolean")) {
      throw invalid("Envie tipos de notificação válidos com valores verdadeiro ou falso.");
    }
    res.json(save(req.user.id, changes));
  });
  return { read, isMuted: (userId, type) => !!findMuted.get(userId, type) };
}
