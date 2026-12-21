import sharp from "sharp";
import { installVerification } from "./profile-verification.js";
import { limiter } from "./security/transport.js";
import { randomBytes } from "node:crypto";

// Keep the public résumé and the location policy separate, including in projections.
const fields = { status: 100, skills: 320, interests: 320, education: 600, experience: 1200, portfolio: 1200 };
const blank = { kind: "personal", theme: "mono", ...Object.fromEntries(Object.keys(fields).map(key => [key, ""])) };
const defaultPolicy = { audience: "everyone", marker: false, age: "unknown", from: "", to: "", until: null };
const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

export async function profileImage(input, invalid, cover = false) {
  if (typeof input !== "string" || !input.length || input.length > 700000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input)) throw invalid("Foto inválida.");
  const bytes = Buffer.from(input, "base64");
  if (bytes.toString("base64") !== input || bytes.length > (cover ? 512 : 256) * 1024)
    throw invalid("Arquivo de imagem muito grande.");
  try {
    const image = sharp(bytes, { animated: !cover, limitInputPixels: 8000000, failOn: "warning" });
    const info = await image.metadata();
    if (info.format === "gif" && !cover && info.pages <= 60 &&
        info.width <= 600 && info.pageHeight <= 600 && info.height * info.width <= 8000000) {
      return await image.resize(320, 320, { fit: "cover", withoutEnlargement: true }).gif().toBuffer();
    }
    if (info.format !== "jpeg" || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw Error();
    if (cover || info.exif || info.xmp || info.iptc || info.icc || info.comments?.length ||
        info.width > 512 || info.height > 512)
      return await image.rotate().resize(cover ? 1200 : 384, cover ? 400 : 384, { fit: "cover" }).jpeg().toBuffer();
    // Preserve the bytes of already cropped, clean JPEGs after full decoding.
    await image.stats();
    return bytes;
  } catch {
    throw invalid("Use uma foto JPEG válida ou um avatar GIF de até 60 quadros.");
  }
}

export function installIdentity(app, { db, auth, text, invalid, now, getUser, isFollowing, restriction, createNotification }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profile_identity (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      resume TEXT NOT NULL, policy TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_covers (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL, bytes BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_requests (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_at TEXT NOT NULL, PRIMARY KEY(user_id,viewer_id), CHECK(user_id<>viewer_id)
    );
    CREATE TABLE IF NOT EXISTS profile_access (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY(user_id,viewer_id),
      FOREIGN KEY(viewer_id,user_id) REFERENCES follows(follower_id,following_id) ON DELETE CASCADE
    );
    CREATE TRIGGER IF NOT EXISTS clear_profile_access AFTER UPDATE OF public_profile ON users
      WHEN NEW.public_profile<>OLD.public_profile
      BEGIN
        DELETE FROM profile_access WHERE user_id=NEW.id;
        DELETE FROM profile_requests WHERE user_id=NEW.id;
      END;
  `);
  const isVerified = installVerification(app,{ db,auth,invalid,protectMinor(id) {
    const account=getUser(id);
    write(account,{ location:{age:"minor"} },undefined,{public_profile:0,show_on_map:0});
    db.prepare("UPDATE users SET public_profile=0,show_on_map=0,latitude=NULL,longitude=NULL WHERE id=?").run(id);
    db.prepare("UPDATE profile_cards SET published=0 WHERE user_id=?").run(id);
    return read(account).location;
  }});
  const stored = db.prepare(`SELECT i.resume,i.policy,c.token FROM users u
      LEFT JOIN profile_identity i ON i.user_id=u.id LEFT JOIN profile_covers c ON c.user_id=u.id WHERE u.id=?`);
  const access = db.prepare("SELECT 1 FROM profile_access WHERE user_id=? AND viewer_id=?");
  // message_blocks is created later in server initialization.
  const blocked = (a, b) => !!db.prepare(`SELECT 1 FROM message_blocks WHERE
    (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)`).get(a,b,b,a);
  const canView = (viewer, u) => !!u && (viewer === u.id ||
    (!restriction(u) && !blocked(viewer, u.id) && (!!u.public_profile || !!access.get(u.id,viewer))));

  function read(account, viewer = account.id) {
    const data = stored.get(account.id);
    const resume = data?.resume ? JSON.parse(data.resume) : blank;
    const badges = [];
    if (resume.skills && resume.experience && resume.education) badges.push("Trajetória completa");
    if (db.prepare(`SELECT 1 FROM posts WHERE author_id=? AND removed_at IS NULL AND audience='profile'
        AND story_until IS NULL AND (publish_at IS NULL OR publish_at<=?) LIMIT 1 OFFSET 9`).get(account.id, now()))
      badges.push("10 publicações");
    const card = account.public_profile && db.prepare("SELECT 1 FROM profile_cards WHERE user_id=? AND published=1").get(account.id);
    return {
      ...resume, badges, card: !!card, verified: isVerified(account.id),
      ...(data?.token && { cover: `/api/covers/${data.token}` }),
      ...(viewer === account.id
        ? { location: data?.policy ? JSON.parse(data.policy) : defaultPolicy }
        : { friends: isFollowing(viewer,account.id) && isFollowing(account.id,viewer) }),
    };
  }

  function write(account, changes, cover, data) {
    const current = read(account);
    if (changes !== undefined && (!changes || Array.isArray(changes) || typeof changes !== "object"))
      throw invalid("Perfil profissional inválido.");
    const resume = { ...blank, kind: changes?.kind ?? current.kind, theme: changes?.theme ?? current.theme };
    if (!["personal","business","creator","organization"].includes(resume.kind) ||
        !["mono","ink","paper"].includes(resume.theme)) throw invalid("Tipo ou tema de perfil inválido.");
    for (const [key, limit] of Object.entries(fields))
      resume[key] = changes && Object.hasOwn(changes,key) ? text(changes[key], key, limit) : current[key];

    const update = changes?.location;
    if (update !== undefined && (!update || typeof update !== "object" || Array.isArray(update)))
      throw invalid("Preferências de localização inválidas.");
    const policy = { ...current.location };
    for (const key of Object.keys(defaultPolicy))
      if (update && Object.hasOwn(update,key)) policy[key] = update[key];

    if (!["unknown","adult","minor"].includes(policy.age) || typeof policy.marker !== "boolean" ||
        !["friends","everyone"].includes(policy.audience) ||
        (policy.until !== null && (typeof policy.until !== "string" || !Number.isFinite(Date.parse(policy.until)))) ||
        (!(policy.from === "" && policy.to === "") && !(typeof policy.from === "string" && validTime.test(policy.from)
          && typeof policy.to === "string" && validTime.test(policy.to) && policy.from !== policy.to)))
      throw invalid("Verifique o público, a idade, o início e o fim da visibilidade.");
    if (current.location.age === "minor" && policy.age !== "minor")
      throw invalid("A proteção para menores requer revisão antes de ser alterada.");
    if (!data.show_on_map) policy.marker = false;
    if (policy.age === "minor") {
      if (current.location.age === "minor" && data.public_profile)
        throw invalid("O perfil protegido precisa permanecer privado.");
      data.public_profile = 0;
      data.show_on_map = 0;
      policy.marker = false;
      data.latitude = data.longitude = null;
    }
    if (policy.marker && policy.age !== "adult") throw invalid("Confirme a maioridade para compartilhar a região no mapa.");
    if (policy.until !== null) policy.until = new Date(policy.until).toISOString();
    db.prepare(`INSERT INTO profile_identity(user_id,resume,policy) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET resume=excluded.resume,policy=excluded.policy`)
      .run(account.id, JSON.stringify(resume), JSON.stringify(policy));
    if (cover === null) db.prepare("DELETE FROM profile_covers WHERE user_id=?").run(account.id);
    else if (cover) db.prepare(`INSERT INTO profile_covers(user_id,token,bytes) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,bytes=excluded.bytes`)
      .run(account.id, randomBytes(16).toString("hex"), cover);
  }

  app.get("/api/covers/:token", auth, noStore, (req, res) => {
    const row = db.prepare("SELECT user_id,bytes FROM profile_covers WHERE token=?").get(req.params.token);
    if (!row || !canView(req.user.id,getUser(row.user_id))) return res.sendStatus(404);
    res.set({ "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" }).send(row.bytes);
  });

  // A request by exact handle has the same response for unknown or blocked accounts.
  app.post("/api/me/follow-requests", auth, noStore, limiter(10,60000,req => req.user.id), (req,res) => {
    const username = text(req.body?.username,"Usuário",31,{ required: true }).replace(/^@/,"").toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw invalid("Usuário inválido.");
    const owner = db.prepare("SELECT * FROM users WHERE username=?").get(username);
    const viewer = req.user.id;
    if (owner && !owner.public_profile && !restriction(owner) && !blocked(viewer, owner.id) && !canView(viewer, owner)) {
      const result = db.prepare("INSERT OR IGNORE INTO profile_requests VALUES (?,?,?)").run(owner.id,viewer,now());
      if (result.changes) createNotification(owner.id,viewer,"follow","pediu para seguir você. Veja Solicitações no seu perfil.");
    }
    res.status(202).json({ received: true });
  });
  app.get("/api/me/follow-requests", auth, noStore, (req,res) => {
    const rows = db.prepare(`SELECT viewer_id AS id,username,name,0 AS approved FROM profile_requests
      JOIN users u ON u.id=viewer_id WHERE user_id=?
      UNION ALL SELECT viewer_id AS id,username,name,1 AS approved FROM profile_access
      JOIN users u ON u.id=viewer_id WHERE user_id=? ORDER BY approved,username`).all(req.user.id,req.user.id);
    res.json(rows.filter(({ id }) => !blocked(id, req.user.id)));
  });
  app.patch("/api/me/follow-requests/:viewer", auth, noStore, (req,res) => {
    const action = req.body?.action;
    const viewer = req.params.viewer, owner = req.user.id;
    if (!["approve","deny","revoke"].includes(action)) throw invalid("Escolha aceitar, recusar ou revogar.");
    const done = db.transaction(() => {
      if (action === "revoke") {
        if (!access.get(owner,viewer)) return false;
        db.prepare("DELETE FROM follows WHERE follower_id=? AND following_id=?").run(viewer,owner);
        return true;
      }
      if (!db.prepare("DELETE FROM profile_requests WHERE user_id=? AND viewer_id=?").run(owner,viewer).changes)
        return false;
      if (action === "approve") {
        if (req.account.public_profile || blocked(owner,viewer) || restriction(getUser(viewer))) return false;
        db.prepare("INSERT OR IGNORE INTO follows VALUES (?,?,?)").run(viewer,owner,now());
        db.prepare("INSERT INTO profile_access VALUES (?,?)").run(owner,viewer);
        createNotification(viewer,owner,"follow","aceitou seu pedido para seguir.");
      }
      return true;
    })();
    if (!done) return res.status(404).json({ error: "Solicitação indisponível." });
    res.json({ followers: db.prepare("SELECT count(*) n FROM follows WHERE following_id=?").get(owner).n });
  });
  return { read, write, canView, blocked };
}
