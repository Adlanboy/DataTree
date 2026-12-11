const pageSize = 30;

export function installProfileNetwork(app, { db, auth, canSeeUser, invalid, decodeCursor, encodeCursor }) {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_follows_followers_page ON follows(following_id,created_at DESC,follower_id DESC);
    CREATE INDEX IF NOT EXISTS idx_follows_following_page ON follows(follower_id,created_at DESC,following_id DESC)`);
  const target = db.prepare("SELECT id FROM users WHERE username=?");
  const queries = Object.fromEntries([
    ["followers", "following_id", "follower_id"],
    ["following", "follower_id", "following_id"],
  ].map(([kind, own, neighbor]) => [kind, [false, true].map((paged) =>
    db.prepare(`SELECT u.id,u.name,u.username,u.avatar_url,f.created_at
      FROM follows f JOIN users u ON u.id=f.${neighbor}
      WHERE f.${own}=? AND (u.public_profile=1 OR u.id=?)
      ${paged ? `AND (f.created_at,f.${neighbor}) < (?,?)` : ""}
      ORDER BY f.created_at DESC,f.${neighbor} DESC LIMIT ?`),
  )]));
  app.get("/api/users/:username/network", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const requested = target.get(req.params.username.toLowerCase());
    if (!requested || !canSeeUser(req.user.id, requested.id))
      return res.status(404).json({ error: "Perfil não encontrado." });
    const { direction = "followers", before } = req.query;
    if (!["followers", "following"].includes(direction)) throw invalid("Tipo de lista inválido.");
    const cursor = decodeCursor(before);
    const rows = queries[direction][cursor ? 1 : 0]
      .all(requested.id, req.user.id, ...(cursor || []), pageSize + 1);
    const page = rows.slice(0, pageSize), last = page.at(-1);
    res.json({
      people: page.map(({ id, name, username, avatar_url }) => ({ id, name, username, avatarUrl: avatar_url || "" })),
      nextCursor: rows.length > pageSize ? encodeCursor(last.created_at, last.id) : null,
    });
  });
}
