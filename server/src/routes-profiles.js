import crypto from "crypto";
import { profileImage } from "./profile-identity.js";
import { installCards } from "./cards.js";
import { installFeedMutes } from "./feed-mutes.js";
import { restriction, installModeration } from "./moderation.js";

export function installProfileRoutes(app, {
  db, invalid, text, bodyText, webUrl, now, id, bool, publicUser,
  getUser, isFollowing, canSeeUser, createNotification, identity,
  cardFields, vault, penalties, auth, userWithStats
}) {
  // ---------- Profile ----------
  installModeration(app, { db, vault, penalties, auth, getUser, publicUser, text, invalid, id, now });
  const unpublishCard = installCards(app, { cardFields, db, auth, invalid, text, restriction });
  app.get("/api/me", auth, (req, res) => {
    const u = getUser(req.user.id);
    if (!u) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json({ ...userWithStats(u, req.user.id), email: u.email, identity: identity.read(u) });
  });
  app.get("/api/avatars/:token", (req, res) => {
    if (!/^[a-f0-9]{32}$/.test(req.params.token)) return res.sendStatus(404);
    const avatar = db.prepare("SELECT bytes FROM profile_avatars WHERE token=?").get(req.params.token);
    if (!avatar) return res.sendStatus(404);
    res.set({
      "Content-Type": avatar.bytes[0] === 71 ? "image/gif" : "image/jpeg", "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    res.send(avatar.bytes);
  });

  app.patch("/api/me/profile", auth, async (req, res) => {
    const body = req.body || {};
    const photo = Object.hasOwn(body, "avatarImage") ? await profileImage(body.avatarImage, invalid) : null;
    const cover = body.coverImage == null ? body.coverImage : await profileImage(body.coverImage, invalid, true);
    const u = getUser(req.user.id);
    if (!u) return res.status(404).json({ error: "Usuário não encontrado." });
    for (const key of ["publicProfile", "showOnMap"]) {
      if (Object.hasOwn(body, key) && typeof body[key] !== "boolean")
        throw invalid(`${key} deve ser verdadeiro ou falso.`);
    }
    const coordinate = (key, previous, limit) => {
      if (!Object.hasOwn(body, key)) return previous;
      const value = body[key];
      if (value === null) return null;
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        Math.abs(value) > limit
      )
        throw invalid(`${key} inválida.`);
      return Math.round(value * 20) / 20;
    };
    const photoToken = photo ? crypto.randomBytes(16).toString("hex") : null;
    const hasUrl = Object.hasOwn(body, "avatarUrl");
    const data = {
      name: bodyText(body, "name", u.name, "Nome", 100, { required: true }),
      bio: bodyText(body, "bio", u.bio, "Bio", 2000),
      role: bodyText(body, "role", u.role, "Profissão", 100),
      city: bodyText(body, "city", u.city, "Cidade", 200),
      website: Object.hasOwn(body, "website")
        ? webUrl(body.website, "Site")
        : u.website,
      avatar_url: photoToken ? `/api/avatars/${photoToken}`
        : hasUrl ? webUrl(body.avatarUrl, "Foto") : u.avatar_url,
      public_profile: Object.hasOwn(body, "publicProfile")
        ? Number(body.publicProfile)
        : u.public_profile,
      show_on_map: Object.hasOwn(body, "showOnMap")
        ? Number(body.showOnMap)
        : u.show_on_map,
      latitude: coordinate("latitude", u.latitude, 90),
      longitude: coordinate("longitude", u.longitude, 180),
    };
    if (!data.public_profile) {
      if (body.showOnMap === true) throw invalid("Só perfis públicos podem aparecer na descoberta.");
      data.show_on_map = 0;
    }
    if (data.show_on_map && (data.latitude === null || data.longitude === null))
      throw invalid("Informe latitude e longitude para aparecer no mapa.");
    db.transaction(() => {
      identity.write(u, body.identity, cover, data);
      db.prepare(
        `UPDATE users SET name=@name,bio=@bio,role=@role,city=@city,website=@website,avatar_url=@avatar_url,
        public_profile=@public_profile,show_on_map=@show_on_map,latitude=@latitude,longitude=@longitude WHERE id=@id`,
      ).run({ ...data, id: req.user.id });
      if (photo) {
        db.prepare(`INSERT INTO profile_avatars (user_id,token,bytes) VALUES (?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET token=excluded.token, bytes=excluded.bytes`)
          .run(req.user.id, photoToken, photo);
      } else if (hasUrl) {
        db.prepare("DELETE FROM profile_avatars WHERE user_id=?").run(req.user.id);
      }
      if (!data.public_profile) unpublishCard(req.user.id);
    })();
    res.json({
      ...userWithStats(getUser(req.user.id), req.user.id),
      identity: identity.read(getUser(req.user.id)),
      email: u.email,
    });
  });

  app.get("/api/users", auth, (req, res) => {
    const q = String(req.query.q || "")
      .trim()
      .toLowerCase();
    const rows = db
      .prepare(
        `SELECT * FROM users WHERE public_profile=1 AND (lower(name) LIKE ? OR lower(username) LIKE ? OR lower(role) LIKE ? OR lower(city) LIKE ?) ORDER BY name LIMIT 30`,
      )
      .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    res.json(rows.filter(u => identity.canView(req.user.id, u) && !restriction(u)).map((u) => userWithStats(u, req.user.id)));
  });
  const feedMutes = installFeedMutes(app, { db, auth, canSeeUser, now });
  app.get("/api/users/:username", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const u = db
      .prepare("SELECT * FROM users WHERE username=?")
      .get(req.params.username.toLowerCase());
    if (!identity.canView(req.user.id, u))
      return res.status(404).json({ error: "Perfil não encontrado." });
    res.json({ ...userWithStats(u, req.user.id), identity: identity.read(u,req.user.id), feedMuted: feedMutes.has(req.user.id, u.id) });
  });
  app.post("/api/users/:id/follow", auth, (req, res) => {
    const target = getUser(req.params.id);
    if (
      !target ||
      ((!bool(target.public_profile) || identity.blocked(req.user.id,target.id)) && !isFollowing(req.user.id, target.id))
    )
      return res.status(404).json({ error: "Usuário não encontrado." });
    if (target.id === req.user.id)
      return res.status(400).json({ error: "Você não pode seguir a si mesmo." });
    const exists = isFollowing(req.user.id, target.id);
    if (exists)
      db.prepare(
        "DELETE FROM follows WHERE follower_id=? AND following_id=?",
      ).run(req.user.id, target.id);
    else {
      db.prepare(
        "INSERT INTO follows (follower_id,following_id,created_at) VALUES (?,?,?)",
      ).run(req.user.id, target.id, now());
      createNotification(
        target.id,
        req.user.id,
        "follow",
        "começou a seguir você.",
      );
    }
    res.json({ following: !exists, user: identity.canView(req.user.id,target)
      ? { ...userWithStats(target, req.user.id), identity: identity.read(target,req.user.id) } : null });
  });
}
