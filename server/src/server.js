import { edgeEligibility } from "./edge.js";
import { installOperations } from "./operations.js";
import { installErasure } from "./security/erasure.js";
import { installAssistant } from "./ai/assistant.js";
import { installAndroidPush } from "./android-push.js";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { migrate } from "./migrations.js";
import { installAccounts } from "./security/accounts.js";
import { createRepetitionFilter, rejectRepeated } from "./security/spam.js";
import { installTransport, limiter } from "./security/transport.js";
import { vault } from "./security/vault.js";
import { attachSockets } from "./sockets.js";
import { installSpaces } from "./spaces.js";
import crypto from "crypto";
import Database from "better-sqlite3";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { installIdentity, profileImage } from "./profile-identity.js";
import { installCards } from "./cards.js";
import { createLiveEvents } from "./events.js";
import { installSearch } from "./search.js";
import { installNearby } from "./nearby.js";
import { installReports } from "./reports.js";
import { createInviteStore } from "./invites.js";
import { installFeed, createTimeline, postVisibility, commentVisibility } from "./feed.js";
import { migrateMessageBlocks, installMessagePrivacy } from "./message-privacy.js";
import { installFileShares } from "./file-shares.js";
import { installPostDrafts } from "./post-drafts.js";
import { installAccountExport } from "./account-export.js";
import { installNotificationPreferences } from "./notification-preferences.js";
import { installProfilePins } from "./profile-pins.js";
import { installBookmarkCollections } from "./bookmark-collections.js";
import { installProfileNetwork } from "./profile-network.js";
import { installFeedMutes } from "./feed-mutes.js";
import { installMessagePages } from "./message-pages.js";
import { createMessageReplies } from "./message-replies.js";
import { installMessageSearch } from "./message-search.js";
import { installMessageAttachments } from "./message-attachments.js";
import { migrateModeration, permissions, restriction, canModerate, installModeration } from "./moderation.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
if (process.env.DATATREE_USE_LOCAL_ENV !== "false") {
  dotenv.config({ path: path.join(ROOT, ".env") });
}
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, "data");
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(ROOT, "uploads");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
const liveEvents = createLiveEvents();
const PORT = Number(process.env.PORT || 3001);
// Keep local sessions valid across restarts without using a publicly known secret.
function sessionSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const secretPath = path.join(DATA_DIR, ".jwt-secret");
  try {
    fs.writeFileSync(secretPath, crypto.randomBytes(48).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return fs.readFileSync(secretPath, "utf8");
}
const JWT_SECRET = sessionSecret();
const db = new Database(path.join(DATA_DIR, "datatree.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", exposedHeaders: ["X-Chat-Revision", "X-Next-Cursor", "X-Latest-Cursor", "X-Feed-Head", "X-Messages-Read", "X-Notifications-Unread"] }));
installTransport(app);
installOperations(app,db,auth);
app.use((req, res, next) => {
  if (
    req.is("application/json") &&
    (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
  ) {
    return res.status(400).json({ error: "Envie um objeto JSON válido." });
  }
  next();
});

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}
function text(value, label, max, { required = false, trim = true } = {}) {
  if (typeof value !== "string") throw invalid(`${label} deve ser um texto.`);
  const result = trim ? value.trim() : value;
  if (required && !result) throw invalid(`${label} é obrigatório.`);
  if (result.length > max)
    throw invalid(`${label}: limite de ${max} caracteres.`);
  return result;
}
function bodyText(body, key, fallback, label, max, options) {
  return Object.hasOwn(body, key)
    ? text(body[key], label, max, options)
    : fallback;
}
function webUrl(value, label) {
  const result = text(value, label, 2000);
  if (!result) return "";
  let url;
  try {
    url = new URL(result);
  } catch {
    throw invalid(`${label}: use uma URL http ou https válida.`);
  }
  if (!["http:", "https:"].includes(url.protocol))
    throw invalid(`${label}: use uma URL http ou https válida.`);
  return result;
}

// ---------- Database ----------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  bio TEXT DEFAULT '', role TEXT DEFAULT 'Usuário', city TEXT DEFAULT '', website TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '', public_profile INTEGER NOT NULL DEFAULT 1,
  show_on_map INTEGER NOT NULL DEFAULT 0, latitude REAL, longitude REAL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profile_avatars (
  user_id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, bytes BLOB NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL, following_id TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY (follower_id, following_id),
  FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, author_id TEXT NOT NULL, content TEXT DEFAULT '',
  file_id TEXT, created_at TEXT NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_saved ON bookmarks(user_id,created_at DESC,post_id DESC);
CREATE INDEX IF NOT EXISTS idx_bookmarks_post ON bookmarks(post_id);
CREATE TABLE IF NOT EXISTS likes (
  post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_id TEXT NOT NULL,
  text TEXT NOT NULL, created_at TEXT NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL, mime_type TEXT DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0, visibility TEXT NOT NULL DEFAULT 'private',
  folder TEXT DEFAULT '', description TEXT DEFAULT '', tags TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS upload_receipts (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  upload_key TEXT NOT NULL,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, upload_key)
);
CREATE INDEX IF NOT EXISTS idx_upload_receipt_file ON upload_receipts(file_id);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, sender_id TEXT NOT NULL, receiver_id TEXT NOT NULL,
  text TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, actor_id TEXT, type TEXT NOT NULL,
  message TEXT NOT NULL, link TEXT DEFAULT '', read_at TEXT, created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author_timeline ON posts(author_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id, receiver_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_history_pair ON messages(sender_id,receiver_id);
CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id, created_at DESC);
`);
migrateModeration(db);
migrate(db);
const postColumns = db.prepare("PRAGMA table_info(posts)").all().map((column) => column.name);
if (!postColumns.includes("edited_at")) db.exec("ALTER TABLE posts ADD COLUMN edited_at TEXT");
if (!postColumns.includes("edit_version")) db.exec("ALTER TABLE posts ADD COLUMN edit_version INTEGER NOT NULL DEFAULT 0");
if (!postColumns.includes("image_alt")) db.exec("ALTER TABLE posts ADD COLUMN image_alt TEXT NOT NULL DEFAULT ''");

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const bool = (v) => Boolean(Number(v));
const publicUser = (row, viewerId) =>
  row
    ? {
        id: row.id,
        name: row.name,
        username: row.username,
        bio: row.bio || "",
        role: row.role || "Usuário",
        title: row.account_role || "usuario",
        ...(row.id === viewerId ? { permissions: permissions(row) } : {}),
        city: row.city || "",
        website: row.website || "",
        avatarUrl: row.avatar_url || "",
        publicProfile: bool(row.public_profile),
        showOnMap: row.id === viewerId && bool(row.show_on_map),
        latitude: row.id === viewerId ? row.latitude : null,
        longitude: row.id === viewerId ? row.longitude : null,
        createdAt: row.created_at,
      }
    : null;
const getUser = (userId) =>
  db.prepare("SELECT * FROM users WHERE id=?").get(userId);
const followersCount = (userId) =>
  db.prepare("SELECT COUNT(*) n FROM follows WHERE following_id=?").get(userId)
    .n;
const followingCount = (userId) =>
  db.prepare("SELECT COUNT(*) n FROM follows WHERE follower_id=?").get(userId)
    .n;
const isFollowing = (a, b) =>
  !!db
    .prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?")
    .get(a, b);
const canSeeUser = (viewerId, ownerId) => {
  const u = getUser(ownerId);
  return identity.canView(viewerId, u);
};
const canAccessFile = (viewerId, file) => {
  if (!file) return false;
  if (file.owner_id === viewerId) return true;
  if (!canSeeUser(viewerId, file.owner_id)) return false;
  if (file.visibility === "public") return true;
  if (file.visibility === "followers")
    return isFollowing(viewerId, file.owner_id);
  return false;
};
const notificationPreferences = installNotificationPreferences(app, { db, auth, invalid });
const sendAndroidPush = installAndroidPush(app, { db, auth, secret: JWT_SECRET });
const createNotification = (userId, actorId, type, message, link = "") => {
  if (actorId && ["like", "comment", "repost"].includes(type) && feed.restricted(userId, actorId)) return;
  if (userId === actorId || (actorId && identity.blocked(userId, actorId)) || notificationPreferences.isMuted(userId, type)) return;
  db.prepare(
    "INSERT INTO notifications (id,user_id,actor_id,type,message,link,created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(id(), userId, actorId, type, message, link, now());
  liveEvents.signal(userId, "notifications");
  sendAndroidPush(userId);
};

const identity = installIdentity(app, { db, auth, text, invalid, now, getUser, isFollowing, restriction, createNotification });

// Seed demo data only once.
if (
  process.env.SEED_DEMO !== "false" &&
  process.env.NODE_ENV !== "production" &&
  db.prepare("SELECT COUNT(*) n FROM users").get().n === 0
) {
  const insert = db.prepare(`INSERT INTO users
    (id,name,username,email,password_hash,bio,role,city,website,public_profile,show_on_map,latitude,longitude,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const ana = "u1",
    lucas = "u2";
  insert.run(
    ana,
    "Ana Clara",
    "anaclara",
    "ana@datatree.local",
    bcrypt.hashSync("123456", 10),
    "Designer e criadora de conteúdo.",
    "Designer",
    "Natal, RN",
    "",
    1,
    1,
    -5.7945,
    -35.211,
    now(),
  );
  insert.run(
    lucas,
    "Lucas Martins",
    "lucasm",
    "lucas@datatree.local",
    bcrypt.hashSync("123456", 10),
    "Desenvolvedor apaixonado por produtos digitais.",
    "Desenvolvedor",
    "Natal, RN",
    "",
    1,
    1,
    -5.805,
    -35.205,
    now(),
  );
  db.prepare(
    "INSERT INTO follows (follower_id,following_id,created_at) VALUES (?,?,?)",
  ).run(ana, lucas, now());
  db.prepare(
    "INSERT INTO follows (follower_id,following_id,created_at) VALUES (?,?,?)",
  ).run(lucas, ana, now());
  db.prepare(
    "INSERT INTO posts (id,author_id,content,created_at) VALUES (?,?,?,?)",
  ).run(
    id(),
    ana,
    "Bem-vindo ao DataTree 2.0 🌳 Agora o conteúdo realmente fica salvo no banco.",
    now(),
  );
  db.prepare(
    "INSERT INTO posts (id,author_id,content,created_at) VALUES (?,?,?,?)",
  ).run(
    id(),
    lucas,
    "Você pode publicar, seguir pessoas, conversar e compartilhar arquivos com permissões.",
    now(),
  );
}

const repetitionDelay = createRepetitionFilter();
const limitPosts = limiter(40,60000,req=>req.user.id);
const limitMessages = limiter(90,60000,req=>req.user.id);
function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token)
    return res.status(401).json({ error: "Faça login para continuar." });
  try {
    const {claims, account} = accounts.check(token, (req.get("user-agent") || "").slice(0,160));
    req.user = claims;
    req.account = account;
  } catch {
    return res
      .status(401)
      .json({ error: "Sessão expirada. Faça login novamente." });
  }
  const blocked = restriction(req.account);
  if (blocked) return res.status(403).json(blocked);
  if (req.method==="POST") {
    if (/^\/api\/posts(?:\/[^/]+\/comments)?\/?$/i.test(req.path)) return limitPosts(req,res,next);
    if (/^\/api\/messages(?:\/upload|\/[^/]+\/(?:sealed|schedule))?\/?$/i.test(req.path)) return limitMessages(req,res,next);
  }
  next();
}

app.get("/api/events", auth, (req, res) => {
  const accountId = req.user.id;
  const expires = req.user.exp * 1000;
  liveEvents.open(accountId, res, () => {
    const account = getUser(accountId);
    return expires > Date.now() && accounts.valid(req.user) && account && !restriction(account);
  });
});

const upload = multer({
  defParamCharset: "utf8",
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, UPLOAD_DIR),
    filename: (_, file, cb) => cb(null, crypto.randomUUID()),
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 4, fieldSize: 20000 },
});

const fields = vault(process.env.FIELD_SECRET || JWT_SECRET);
const accounts = installAccounts(app, {
  db, auth, secret: JWT_SECRET, vault: fields, getUser, restriction, invalid,
  respond: (res, user, token) => res.json({
    token, user: { ...userWithStats(user, user.id), email: user.email, identity: identity.read(user) }
  })
});
const bindLive = server => attachSockets(server, { accounts, getUser, restriction, liveEvents });
function userWithStats(user, viewerId = user.id) {
  const p = publicUser(user, viewerId);
  return {
    ...p,
    posts: feed.count(user.id, viewerId),
    followers: followersCount(user.id),
    following: followingCount(user.id),
    isFollowing: viewerId ? isFollowing(viewerId, user.id) : false,
  };
}
function serializeFile(f) {
  return {
    id: f.id,
    name: f.original_name,
    type: f.mime_type,
    size: f.size_bytes,
    visibility: f.visibility,
    folder: f.folder || "",
    description: f.description || "",
    tags: f.tags || "",
    createdAt: f.created_at,
    ownerId: f.owner_id,
    streamable: /^(video\/|audio\/|application\/pdf$)/.test(f.mime_type),
    downloadUrl: `/api/files/${f.id}/download`,
    previewUrl: `/api/files/${f.id}/preview`,
  };
}
const bookmarkExists = db.prepare("SELECT 1 FROM bookmarks WHERE user_id=? AND post_id=?");
// Identity and its privacy-aware post count are stable during a synchronous
// response. Never share them across different viewers or requests.
function serializePage(rows, viewerId, extra = () => ({})) {
  const authors = new Map();
  return rows.map((post) => ({ ...serializePost(post, viewerId, authors), ...extra(post) }));
}
function serializePost(p, viewerId, authors = new Map()) {
  if (!authors.has(p.author_id)) {
    const user = getUser(p.author_id);
    authors.set(p.author_id, { user, summary: userWithStats(user, viewerId) });
  }
  const { user: author, summary } = authors.get(p.author_id);
  const likeCount = db
    .prepare("SELECT COUNT(*) n FROM likes WHERE post_id=?")
    .get(p.id).n;
  const commentCount = db
    .prepare(`SELECT COUNT(*) n FROM comments WHERE post_id=@post AND deleted_at IS NULL AND ${commentVisibility("comments")}`)
    .get({ post: p.id, viewer: viewerId }).n;
  const liked = !!db
    .prepare("SELECT 1 FROM likes WHERE post_id=? AND user_id=?")
    .get(p.id, viewerId);
  const file = p.file_id
    ? db.prepare("SELECT * FROM files WHERE id=?").get(p.file_id)
    : null;
  const fileVisible = canAccessFile(viewerId, file);
  return {
    ...feed.details(p, viewerId),
    id: p.id,
    content: p.content,
    createdAt: p.created_at,
    editedAt: p.edited_at ?? null,
    editVersion: p.edit_version ?? 0,
    author: summary,
    likes: likeCount,
    comments: commentCount,
    liked,
    bookmarked: !!bookmarkExists.get(viewerId, p.id),
    reposts: db.prepare("SELECT COUNT(*) n FROM reposts WHERE post_id=?").get(p.id).n,
    reposted: !!db.prepare("SELECT 1 FROM reposts WHERE post_id=? AND user_id=?").get(p.id, viewerId),
    canRemove: canModerate(getUser(viewerId), author),
    file: fileVisible ? serializeFile(file) : null,
    fileUnavailable: !!file && !fileVisible,
    imageAlt: fileVisible && file.mime_type?.startsWith("image/") ? (p.image_alt || "") : null,
  };
}

app.get("/api/health", (req, res) =>
  res.json({ ok: true, service: "datatree-api", version: "2.0.0" }),
);

// ---------- Auth ----------
const registrationInvites = createInviteStore(db);
const inviteOnly = process.env.DATATREE_INVITE_ONLY === "1";
const inviteRequired = (res) => res.status(403).json({
  code: "INVITE_REQUIRED", error: "Use um convite válido, dentro do prazo e ainda não utilizado.",
});
app.get("/api/auth/options", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ inviteOnly });
});
app.post("/api/auth/register", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const body = req.body || {};
  const invite = inviteOnly ? registrationInvites.validate(body.inviteCode) : null;
  if (inviteOnly && !invite) return inviteRequired(res);
  const name = text(body.name, "Nome", 100, { required: true });
  const cleanUsername = text(body.username, "Usuário", 31, { required: true })
    .replace(/^@/, "")
    .toLowerCase();
  const email = text(body.email, "Email", 254, {
    required: true,
  }).toLowerCase();
  const password = text(body.password, "Senha", 72, {
    required: true,
    trim: false,
  });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw invalid("Email inválido.");
  if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72)
    throw invalid(
      "A senha precisa ter pelo menos 6 caracteres e no máximo 72 bytes.",
    );
  if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername))
    throw invalid("Usuário: use 3–30 caracteres (a-z, 0-9, ponto, _ ou -).");
  if (
    db
      .prepare("SELECT 1 FROM users WHERE lower(email)=? OR username=?")
      .get(email, cleanUsername)
  )
    return res.status(409).json({ error: "Email ou usuário já cadastrado." });
  const user = {
    id: id(),
    name,
    username: cleanUsername,
    email,
    password_hash: await bcrypt.hash(password, 10),
    bio: "",
    role: "Usuário",
    city: "",
    website: "",
    avatar_url: "",
    public_profile: 1,
    show_on_map: 0,
    latitude: null,
    longitude: null,
    created_at: now(),
  };
  try {
    const created = db.transaction(() => {
      if (inviteOnly && !registrationInvites.claim(invite)) return false;
      db.prepare(
        `INSERT INTO users (id,name,username,email,password_hash,bio,role,city,website,avatar_url,public_profile,show_on_map,latitude,longitude,created_at)
        VALUES (@id,@name,@username,@email,@password_hash,@bio,@role,@city,@website,@avatar_url,@public_profile,@show_on_map,@latitude,@longitude,@created_at)`,
      ).run(user);
      return true;
    })();
    if (!created) return inviteRequired(res);
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
      return res.status(409).json({ error: "Email ou usuário já cadastrado." });
    throw error;
  }
  res.status(201).json({
    token: accounts.issue(user, req),
    user: { ...userWithStats(user, user.id), email: user.email, identity: identity.read(user) },
  });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") > 72
  )
    return res.status(401).json({ error: "Email ou senha inválidos." });
  const user = db
    .prepare("SELECT * FROM users WHERE lower(email)=lower(?)")
    .get(String(email || "").trim());
  if (
    !user ||
    !(await bcrypt.compare(String(password || ""), user.password_hash))
  )
    return res.status(401).json({ error: "Email ou senha inválidos." });
  accounts.login(req,res,user);
});

// ---------- Profile ----------
installModeration(app, { db, auth, getUser, publicUser, text, invalid, id, now });
const unpublishCard = installCards(app, { db, auth, invalid, text, restriction });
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

migrateMessageBlocks(db);
const feed = installFeed(app, { db, auth, invalid, now, text, canAccessFile, serializeFile, createNotification });
function canViewPost(viewerId, post) {
  return !!post && !!feed.find(viewerId, post.id);
}
installSearch(app, { db, auth, invalid });

// ---------- Feed / posts ----------
const timelineLimit = 50;
const getTimeline = createTimeline(db, { now, invalid, limit: timelineLimit });
const feedHead = (row) => row ? timelineCursor(row.timeline_at, row.id) : "empty";
app.get("/api/feed/head", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const [top] = getTimeline(req.user.id, req.query.scope ?? "community", null, true);
  res.json({ head: feedHead(top) });
});
app.get("/api/feed", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const before = beforeTimeline(req.query.before);
  const rows = getTimeline(req.user.id, req.query.scope ?? "community", before, false);
  if (!before) res.set("X-Feed-Head", feedHead(rows[0]));
  const page = rows.slice(0, timelineLimit);
  if (rows.length > timelineLimit) {
    const last = page.at(-1);
    res.set("X-Next-Cursor", timelineCursor(last.timeline_at, last.id));
  }
  res.json(serializePage(page, req.user.id));
});
app.get("/api/videos", auth, (req, res) => {
  const offset = Number(req.query.offset || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw invalid("Página inválida.");
  const rows = db.prepare(`SELECT p.* FROM posts p JOIN users u ON u.id=p.author_id
    JOIN files f ON f.id=p.file_id WHERE ${postVisibility} AND f.mime_type LIKE 'video/%'
    AND p.story_until IS NULL AND (p.publish_at IS NULL OR p.publish_at<=@now)
    AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=@viewer AND h.post_id=p.id)
    AND (f.owner_id=@viewer OR f.visibility='public' OR (f.visibility='followers' AND EXISTS
      (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=f.owner_id)))
    ORDER BY p.created_at DESC, p.rowid DESC LIMIT 11 OFFSET @offset`).all({ viewer: req.user.id, now: now(), offset });
  res.json({ posts: serializePage(rows.slice(0, 10), req.user.id),
    nextOffset: rows.length > 10 ? offset + 10 : null });
});
const readProfilePin = installProfilePins(app, { db, auth });
app.get("/api/users/:username/posts", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const user = db
    .prepare("SELECT * FROM users WHERE username=?")
    .get(req.params.username.toLowerCase());
  if (!user || !canSeeUser(req.user.id, user.id))
    return res.status(404).json({ error: "Perfil não encontrado." });
  const rows = db
    .prepare(
      `SELECT p.*, (p.id IS pin.post_id) AS pinned FROM posts p
      JOIN users u ON u.id=p.author_id
      LEFT JOIN profile_pins pin ON pin.owner_id=p.author_id
      WHERE p.author_id=@author AND ${postVisibility}
      AND (p.story_until IS NULL OR p.highlight=1) AND (p.publish_at IS NULL OR p.publish_at<=@now)
      ORDER BY pinned DESC, p.created_at DESC, p.id DESC`,
    )
    .all({ author: user.id, viewer: req.user.id, now: now() });
  res.json(serializePage(rows, req.user.id, (post) => ({ pinned: Boolean(post.pinned) })));
});
const bookmarkPageSize = 20;
const timelineCursor = (timestamp, postId) => Buffer.from(JSON.stringify([timestamp, postId])).toString("base64url");
function beforeTimeline(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,240}$/.test(value)) throw invalid("Página inválida.");
  let values;
  try { values = JSON.parse(Buffer.from(value, "base64url").toString("utf8")); }
  catch { throw invalid("Página inválida."); }
  if (!Array.isArray(values) || values.length !== 2 ||
      typeof values[0] !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(values[0]) ||
      typeof values[1] !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(values[1])) {
    throw invalid("Página inválida.");
  }
  return values;
}
installProfileNetwork(app, { db, auth, canSeeUser, invalid, decodeCursor: beforeTimeline, encodeCursor: timelineCursor });
const bookmarkCollections = installBookmarkCollections(app, { db, auth, text, id });
const foldBookmarkSearch = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
db.function("bookmark_search_text", { deterministic: true }, foldBookmarkSearch);
function sendBookmarks(req, res, { collection, before: cursor }, search = null) {
  res.set("Cache-Control", "private, no-store");
  const before = beforeTimeline(cursor);
  if (collection !== undefined && typeof collection !== "string") throw invalid("Coleção inválida.");
  if (collection !== undefined && collection !== "unfiled" && !bookmarkCollections.owns(req.user.id, collection))
    return res.status(404).json({ error: "Coleção não encontrada." });
  const rows = db.prepare(`SELECT p.*, b.created_at AS bookmarked_at, membership.collection_id
    FROM bookmarks b
    JOIN posts p ON p.id=b.post_id
    JOIN users u ON u.id=p.author_id
    LEFT JOIN bookmark_membership membership ON membership.owner_id=b.user_id AND membership.post_id=b.post_id
    WHERE b.user_id=@viewer AND ${postVisibility}
    ${collection === "unfiled" ? "AND membership.collection_id IS NULL" : collection ? "AND membership.collection_id=?" : ""}
    ${before ? "AND (b.created_at,b.post_id) < (?,?)" : ""}
    ${search ? `AND (instr(bookmark_search_text(COALESCE(p.content,'')), ?) > 0
      OR instr(bookmark_search_text(u.name), ?) > 0 OR instr('@' || u.username, ?) > 0)` : ""}
    ORDER BY b.created_at DESC, b.post_id DESC LIMIT ?`)
    .all({ viewer: req.user.id, now: now() }, ...(collection && collection !== "unfiled" ? [collection] : []),
      ...(before || []), ...(search ? [search, search, search] : []), bookmarkPageSize + 1);
  const page = rows.slice(0, bookmarkPageSize);
  const last = page.at(-1);
  res.json({
    posts: serializePage(page, req.user.id, (row) => ({ collectionId: row.collection_id })),
    nextCursor: rows.length > bookmarkPageSize
      ? timelineCursor(last.bookmarked_at, last.id)
      : null,
  });
}
app.get("/api/bookmarks", auth, (req, res) => sendBookmarks(req, res, req.query));
app.post("/api/bookmarks/search", (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, auth, (req, res) => {
  const query = foldBookmarkSearch(text(req.body?.query, "Busca", 100, { required: true }));
  if (Array.from(query).length < 2) throw invalid("Digite pelo menos dois caracteres para buscar nos salvos.");
  return sendBookmarks(req, res, req.body, query);
});
app.put("/api/posts/:id/bookmark", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  db.prepare("INSERT OR IGNORE INTO bookmarks (user_id,post_id,created_at) VALUES (?,?,?)")
    .run(req.user.id, req.params.id, now());
  res.json({ bookmarked: true });
});
app.delete("/api/posts/:id/bookmark", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  db.prepare("DELETE FROM bookmarks WHERE user_id=? AND post_id=?").run(req.user.id, req.params.id);
  res.json({ bookmarked: false });
});
app.get("/api/posts/:id", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  res.json(serializePost(post, req.user.id));
});
const drafts = installPostDrafts(app, { db, auth, text, id, invalid, now });
app.post("/api/posts", auth, (req, res) => {
  const body = req.body || {};
  const content = bodyText(body, "content", "", "Publicação", 5000);
  const fileId = body.fileId ?? null;
  const usesDraft = Object.hasOwn(body, "draftRevision");
  if (fileId !== null && typeof fileId !== "string")
    throw invalid("Arquivo inválido.");
  if (!content && !fileId)
    return res.status(400).json({ error: "Escreva algo ou anexe um arquivo." });
  const file = fileId && db.prepare("SELECT * FROM files WHERE id=?").get(fileId);
  if (fileId && (!file || file.owner_id !== req.user.id))
    return res.status(403).json({ error: "Arquivo inválido." });
  const imageAlt = bodyText(body, "imageAlt", "", "Descrição da imagem", 300);
  if (imageAlt && !file?.mime_type?.startsWith("image/")) throw invalid("A descrição precisa de uma imagem anexada.");
  const wait = repetitionDelay(req.user.id, content);
  if (wait) return rejectRepeated(res, wait);
  const post = {
    id: id(),
    author_id: req.user.id,
    content: String(content).trim(),
    file_id: fileId,
    image_alt: imageAlt,
    created_at: now(),
  };
  const created = db.transaction(() => {
    if (usesDraft && !drafts.consume(req.user.id, body.draftRevision)) return false;
    feed.save(post, file, body);
    return true;
  })();
  if (!created) return drafts.conflict(res);
  res.status(201).json(serializePost(feed.find(req.user.id, post.id), req.user.id));
});
app.patch("/api/posts/:id", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post || !feed.mayEdit(post, req.user.id)) return res.status(404).json({ error: "Publicação não encontrada." });
  const { editVersion } = req.body || {};
  if (!Number.isSafeInteger(editVersion) || editVersion < 0) throw invalid("Versão da publicação inválida.");
  const content = bodyText(req.body || {}, "content", post.content, "Publicação", 5000);
  const file = post.file_id && db.prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
    .get(post.file_id, post.author_id);
  if (Object.hasOwn(req.body || {}, "imageAlt") && file && !canAccessFile(req.user.id, file))
    throw invalid("Você não tem acesso à descrição desta imagem.");
  const imageAlt = bodyText(req.body || {}, "imageAlt", post.image_alt, "Descrição da imagem", 300);
  if (imageAlt && !file?.mime_type?.startsWith("image/")) throw invalid("A descrição precisa de uma imagem anexada.");
  if (!content && !file) throw invalid("Escreva algo para salvar esta publicação.");
  const conflict = () => res.status(409).json({
    code: "POST_EDIT_CONFLICT", error: "Esta publicação mudou em outra sessão. Confira a versão atual antes de salvar.",
  });
  if (post.edit_version !== editVersion) return conflict();
  if (post.content === content && post.image_alt === imageAlt) return res.json(serializePost(post, req.user.id));
  const update = db.transaction(() => {
    const result = db.prepare(`UPDATE posts SET content=?, image_alt=?, edited_at=?, edit_version=edit_version+1
      WHERE id=? AND author_id=? AND removed_at IS NULL AND edit_version=?`)
      .run(content, imageAlt, now(), post.id, post.author_id, editVersion);
    if (result.changes) feed.index({ ...post, content }, post.content, req.user.id);
    return result;
  })();
  if (!update.changes) return conflict();
  const saved = db.prepare("SELECT * FROM posts WHERE id=?").get(post.id);
  res.json(serializePost(saved, req.user.id));
});
app.delete("/api/posts/:id", auth, (req, res) => {
  const p = db
    .prepare("SELECT * FROM posts WHERE id=? AND author_id=? AND removed_at IS NULL")
    .get(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: "Publicação não encontrada." });
  db.prepare("DELETE FROM posts WHERE id=?").run(p.id);
  res.status(204).end();
});
app.post("/api/posts/:id/like", auth, (req, res) => {
  const p = feed.find(req.user.id, req.params.id);
  if (!p)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const exists = !!db
    .prepare("SELECT 1 FROM likes WHERE post_id=? AND user_id=?")
    .get(p.id, req.user.id);
  if (exists)
    db.prepare("DELETE FROM likes WHERE post_id=? AND user_id=?").run(
      p.id,
      req.user.id,
    );
  else {
    db.prepare(
      "INSERT INTO likes (post_id,user_id,created_at) VALUES (?,?,?)",
    ).run(p.id, req.user.id, now());
    createNotification(
      p.author_id,
      req.user.id,
      "like",
      "curtiu sua publicação.",
      `post:${p.id}`,
    );
  }
  res.json({
    liked: !exists,
    likes: db.prepare("SELECT COUNT(*) n FROM likes WHERE post_id=?").get(p.id)
      .n,
  });
});
app.post("/api/posts/:id/repost", auth, (req, res) => {
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const exists = !!db.prepare("SELECT 1 FROM reposts WHERE post_id=? AND user_id=?").get(post.id, req.user.id);
  if (exists) db.prepare("DELETE FROM reposts WHERE post_id=? AND user_id=?").run(post.id, req.user.id);
  else {
    db.prepare("INSERT INTO reposts (post_id,user_id,created_at) VALUES (?,?,?)").run(post.id, req.user.id, now());
    createNotification(post.author_id, req.user.id, "repost", "repostou sua publicação.", `post:${post.id}`);
  }
  res.json({ reposted: !exists, reposts: db.prepare("SELECT COUNT(*) n FROM reposts WHERE post_id=?").get(post.id).n });
});
const commentColumns = db.prepare("PRAGMA table_info(comments)").all();
if (!commentColumns.some((column) => column.name === "parent_id"))
  db.exec("ALTER TABLE comments ADD COLUMN parent_id TEXT REFERENCES comments(id) ON DELETE SET NULL");
if (!commentColumns.some((column) => column.name === "edited_at"))
  db.exec("ALTER TABLE comments ADD COLUMN edited_at TEXT");
if (!commentColumns.some((column) => column.name === "edit_version"))
  db.exec("ALTER TABLE comments ADD COLUMN edit_version INTEGER NOT NULL DEFAULT 0");
if (!commentColumns.some((column) => column.name === "deleted_at"))
  db.exec("ALTER TABLE comments ADD COLUMN deleted_at TEXT");
db.exec(`CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id) WHERE parent_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_comments_post_time ON comments(post_id,created_at)`);
app.get("/api/posts/:id/comments", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const rows = db
    .prepare(
      `SELECT c.*,u.name,u.username,i.file_id,(pin.comment_id IS NOT NULL AND c.deleted_at IS NULL) AS pinned,
       (SELECT COUNT(*) FROM comment_likes WHERE comment_id=c.id) AS likes,
       EXISTS (SELECT 1 FROM comment_likes WHERE comment_id=c.id AND user_id=@viewer) AS liked
       FROM comments c JOIN users u ON u.id=c.user_id
       LEFT JOIN comment_images i ON i.comment_id=c.id
       LEFT JOIN comment_pins pin ON pin.post_id=c.post_id AND pin.comment_id=c.id
       WHERE c.post_id=@post AND ${commentVisibility("c")}
       AND (c.deleted_at IS NULL OR EXISTS (SELECT 1 FROM comments r WHERE r.parent_id=c.id AND r.deleted_at IS NULL AND ${commentVisibility("r")}))
       ORDER BY pinned DESC,c.created_at ASC,c.rowid ASC`,
    )
    .all({ post: post.id, viewer: req.user.id });
  res.json(
    rows.map((c) => c.deleted_at ? { id: c.id, parentId: c.parent_id, deleted: true } : {
      ...feed.commentDetails(c, req.user.id),
      id: c.id,
      text: c.text,
      createdAt: c.created_at,
      parentId: c.parent_id,
      editedAt: c.edited_at,
      editVersion: c.edit_version,
      user: { id: c.user_id, name: c.name, username: c.username },
    }),
  );
});
app.post("/api/posts/:id/comments", auth, (req, res) => {
  const commentText = text(req.body?.text, "Comentário", 2000, {
    required: true,
  });
  const p = feed.find(req.user.id, req.params.id);
  if (!p)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const requestedParent = req.body?.parentId ?? null;
  let parent = null;
  if (requestedParent !== null) {
    if (typeof requestedParent !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestedParent))
      throw invalid("Comentário inválido.");
    parent = db.prepare(`SELECT id,user_id FROM comments WHERE id=@id AND post_id=@post AND parent_id IS NULL AND deleted_at IS NULL
      AND ${commentVisibility("comments")}`).get({ id: requestedParent, post: p.id, viewer: req.user.id });
    if (!parent) return res.status(404).json({ error: "Comentário original não encontrado nesta publicação." });
  }
  const wait = repetitionDelay(req.user.id, commentText);
  if (wait) return rejectRepeated(res, wait);
  const c = {
    id: id(),
    post_id: p.id,
    user_id: req.user.id,
    text: commentText,
    created_at: now(),
    parent_id: parent?.id ?? null,
  };
  db.transaction(() => {
    db.prepare(
      "INSERT INTO comments (id,post_id,user_id,text,created_at,parent_id) VALUES (@id,@post_id,@user_id,@text,@created_at,@parent_id)",
    ).run(c);
    feed.attachComment(c, req.body?.fileId);
  })();
  const recipient = parent?.user_id ?? p.author_id;
  if (feed.canReadComment(recipient, c.id)) createNotification(
    recipient,
    req.user.id,
    "comment",
    parent ? "respondeu ao seu comentário." : "comentou na sua publicação.",
    `post:${p.id}:comment:${c.id}`,
  );
  res.status(201).json(c);
});

app.patch("/api/posts/:id/comments/:commentId", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const current = db.prepare("SELECT id,text,edited_at,edit_version FROM comments WHERE id=? AND post_id=? AND user_id=? AND deleted_at IS NULL")
    .get(req.params.commentId, req.params.id, req.user.id);
  if (!current) return res.status(404).json({ error: "Comentário não encontrado." });
  const nextText = text(req.body?.text, "Comentário", 2000, { required: true });
  const { editVersion } = req.body;
  if (!Number.isSafeInteger(editVersion) || editVersion < 0) throw invalid("Versão do comentário inválida.");
  const conflict = () => res.status(409).json({
    code: "COMMENT_EDIT_CONFLICT", error: "O comentário mudou em outra aba. Confira a versão atual antes de salvar.",
  });
  if (current.edit_version !== editVersion) return conflict();
  if (current.text === nextText) return res.json({
    id: current.id, text: current.text, editedAt: current.edited_at, editVersion,
  });
  const editedAt = now();
  const saved = db.prepare(`UPDATE comments SET text=?,edited_at=?,edit_version=edit_version+1
    WHERE id=? AND post_id=? AND user_id=? AND edit_version=? AND deleted_at IS NULL`)
    .run(nextText, editedAt, current.id, req.params.id, req.user.id, editVersion);
  if (!saved.changes) return conflict();
  return res.json({ id: current.id, text: nextText, editedAt, editVersion: editVersion + 1 });
});

app.delete("/api/posts/:id/comments/:commentId", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const post = feed.find(req.user.id, req.params.id);
  if (!post)
    return res.status(404).json({ error: "Publicação não encontrada." });
  const result = db.prepare(`UPDATE comments SET text='',edited_at=NULL,deleted_at=COALESCE(deleted_at,?)
    WHERE id=? AND post_id=? AND user_id=?`).run(now(), req.params.commentId, req.params.id, req.user.id);
  if (!result.changes) return res.status(404).json({ error: "Comentário não encontrado." });
  return res.status(204).end();
});

installReports(app, { db, auth, canViewPost, getUser, text, invalid, id, now });

// ---------- Files ----------
import { verifyUpload, checkName } from "./upload-safety.js";
import { installUploadParts } from "./upload-parts.js";
import { installLibrary } from "./library.js";
import { installMedia } from "./media.js";
app.use(["/api/files","/api/library","/api/messages/upload"],(req,res,next) => {
  if (!["GET","HEAD"].includes(req.method)) res.once("finish", () => {
    if (req.user && res.statusCode < 300 && !req.path.endsWith("/stream") && !req.path.endsWith("/progress"))
      liveEvents.signal(req.user.id,"files");
  });
  next();
});
const mediaWorker = installMedia(app, { db, auth, canAccessFile, uploadDir: UPLOAD_DIR, invalid, now });
app.get("/api/files", auth, (req, res) => {
  const rows = db
    .prepare("SELECT * FROM files WHERE owner_id=? ORDER BY created_at DESC")
    .all(req.user.id);
  res.set("Cache-Control", "private, no-store").json(rows.map(serializeFile));
});
const knownUpload = db.prepare(`SELECT f.* FROM upload_receipts r JOIN files f ON f.id=r.file_id
  WHERE r.owner_id=? AND r.upload_key=?`);
const insertFile = db.transaction((f, key) => {
  library.checkCapacity(f.owner_id, f.size_bytes);
  db.prepare(
    `INSERT INTO files (id,owner_id,original_name,stored_name,mime_type,size_bytes,visibility,folder,description,tags,created_at)
    VALUES (@id,@owner_id,@original_name,@stored_name,@mime_type,@size_bytes,@visibility,@folder,@description,@tags,@created_at)`,
  ).run(f);
  library.record(f);
  if (key) db.prepare("INSERT INTO upload_receipts(owner_id,upload_key,file_id) VALUES (?,?,?)")
    .run(f.owner_id, key, f.id);
});
const library = installLibrary(app, { db, auth, invalid, text, now, id, uploadDir: UPLOAD_DIR, insertFile, mediaWorker,
  serializeFile, getUser, restriction });
const validUpload = claims => accounts.valid(claims) && !restriction(getUser(claims.id));
installUploadParts(app, { auth, valid:validUpload, getUser, db, uploadDir:UPLOAD_DIR,
  checkCapacity:library.checkCapacity, knownUpload, publish:publishUpload, invalid, text });
app.post("/api/files/upload", auth, upload.single("file"), (req,res) => publishUpload(req,res,req.get("X-Upload-Key")));
async function publishUpload(req, res, key) {
  if (!req.file) return res.status(400).json({ error: "Selecione um arquivo." });
  let saved, status;
  try {
    if (key !== undefined && !/^[a-f0-9]{32}$/.test(key)) throw invalid("Identificador de envio inválido.");
    const verified = await verifyUpload(req.file);
    if (!validUpload(req.user)) {
      fs.rmSync(req.file.path, { force: true });
      return res.sendStatus(401);
    }
    const existing = key && knownUpload.get(req.user.id, key);
    if (existing) {
      fs.rmSync(req.file.path, { force: true });
      saved = existing;
      status = 200;
    } else {
      const body = req.body || {};
      const visibility = body.visibility ?? "private";
      if (!["public", "followers", "private"].includes(visibility))
        throw invalid("Visibilidade inválida.");
      saved = {
        id: id(),
        owner_id: req.user.id,
        original_name: text(req.file.originalname, "Nome do arquivo", 255, { required: true }),
        stored_name: req.file.filename,
        mime_type: verified.mimetype,
        size_bytes: verified.size,
        sha256: verified.sha256,
        visibility,
        folder: bodyText(body, "folder", "", "Pasta", 255),
        description: bodyText(body, "description", "", "Descrição", 5000),
        tags: bodyText(body, "tags", "", "Tags", 500),
        created_at: now(),
      };
      insertFile.immediate(saved, key);
      status = 201;
    }
  } catch (error) {
    fs.rmSync(req.file.path, { force: true });
    throw error;
  }
  if (status === 201) mediaWorker.prepare(saved);
  res.status(status).json(serializeFile(saved));
}
const ownsMoveFile = db.prepare("SELECT 1 FROM files WHERE id=? AND owner_id=?");
const moveFileToFolder = db.prepare("UPDATE files SET folder=? WHERE id=? AND owner_id=?");
const moveOwnedFiles = db.transaction((ownerId, ids, folder) => {
  if (!ids.every((fileId) => ownsMoveFile.get(fileId, ownerId))) return false;
  library.ensureFolder(ownerId, folder);
  for (const fileId of ids) moveFileToFolder.run(folder, fileId, ownerId);
  return true;
});
app.patch("/api/files/batch/folder", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { ids, folder } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 ||
      ids.some((value) => typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) ||
      new Set(ids).size !== ids.length) throw invalid("Selecione de 1 a 50 arquivos diferentes.");
  if (typeof folder !== "string") throw invalid("Escolha a pasta de destino.");
  const nextFolder = text(folder, "Pasta", 255);
  if (!moveOwnedFiles.immediate(req.user.id, ids, nextFolder))
    return res.status(404).json({ error: "Algum arquivo não está mais disponível. Nenhum arquivo foi movido." });
  return res.json({ moved: ids.length, folder: nextFolder });
});
app.patch("/api/files/folders/rename", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const from = text(req.body?.from, "Pasta atual", 255, { required: true });
  const to = text(req.body?.to, "Novo nome", 255, { required: true });
  if (from === to) throw invalid("Escolha um nome diferente.");
  const result = library.rename.immediate(req.user.id, from, to);
  if (result.missing) return res.status(404).json({ error: "Esta pasta não está mais disponível." });
  if (result.conflict) return res.status(409).json({ error: "Já existe uma pasta com esse nome. Escolha outro." });
  return res.json({ folder: to, renamed: result.renamed });
});
app.patch("/api/files/:id", auth, (req, res) => {
  const f = db
    .prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
    .get(req.params.id, req.user.id);
  if (!f) return res.status(404).json({ error: "Arquivo não encontrado." });
  const body = req.body || {};
  const visibility = body.visibility ?? f.visibility;
  if (!["public", "followers", "private"].includes(visibility))
    throw invalid("Visibilidade inválida.");
  const name = bodyText(body, "name", f.original_name, "Nome do arquivo", 255, {
    required: true,
  });
  if (/[\/\\\x00-\x1f]/.test(name)) throw invalid("Nome de arquivo inválido.");
  checkName(name);
  const nextFolder = bodyText(body, "folder", f.folder || "", "Pasta", 255);
  db.prepare(
    "UPDATE files SET original_name=?,visibility=?,folder=?,description=?,tags=? WHERE id=?",
  ).run(
    name,
    visibility,
    nextFolder,
    bodyText(body, "description", f.description || "", "Descrição", 5000),
    bodyText(body, "tags", f.tags || "", "Tags", 500),
    f.id,
  );
  library.ensureFolder(req.user.id, nextFolder);
  res.json(
    serializeFile(db.prepare("SELECT * FROM files WHERE id=?").get(f.id)),
  );
});
app.delete("/api/files/:id", auth, (req, res) => {
  const f = db
    .prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
    .get(req.params.id, req.user.id);
  if (!f) return res.status(404).json({ error: "Arquivo não encontrado." });
  db.transaction(() => {
    library.trash(f);
    db.prepare("DELETE FROM posts WHERE file_id=? AND trim(content)=''").run(
      f.id,
    );
    db.prepare("UPDATE posts SET file_id=NULL, image_alt='' WHERE file_id=?").run(f.id);
    db.prepare("UPDATE post_drafts SET image_alt='' WHERE file_id=?").run(f.id);
    db.prepare("DELETE FROM files WHERE id=?").run(f.id);
  })();
  mediaWorker.discard(f.id);
  res.status(204).end();
});
installFileShares(app, { db, auth, invalid, now, uploadDir: UPLOAD_DIR, restriction });
const textPreviewBytes = 64 * 1024;
app.get("/api/files/:id/preview", auth, async (req, res) => {
  const f = db.prepare("SELECT * FROM files WHERE id=?").get(req.params.id);
  res.set("Cache-Control", "private, no-store");
  if (!f || !canAccessFile(req.user.id, f))
    return res.status(403).json({ error: "Você não tem permissão para visualizar este arquivo." });
  const absolute = path.join(UPLOAD_DIR, f.stored_name);
  if (f.mime_type === "text/plain") {
    let handle;
    try {
      handle = await fs.promises.open(absolute, "r");
      const buffer = Buffer.alloc(textPreviewBytes + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      const truncated = length > textPreviewBytes;
      const bytes = buffer.subarray(0, Math.min(length, textPreviewBytes));
      const preview = new TextDecoder().decode(bytes, { stream: truncated });
      return res.set("X-Content-Type-Options", "nosniff").json({ text: preview, truncated });
    } catch (error) {
      if (error.code === "ENOENT") return res.status(404).json({ error: "Arquivo não está disponível no servidor." });
      throw error;
    } finally {
      await handle?.close();
    }
  }
  if (f.mime_type === "image/svg+xml" || !/^(image|video|audio)\//.test(f.mime_type || ""))
    return res.status(415).json({ error: "Este formato não tem prévia." });
  if (!fs.existsSync(absolute))
    return res
      .status(404)
      .json({ error: "Mídia não está disponível no servidor." });
  res.setHeader("Content-Type", f.mime_type);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  edgeEligibility(res,f);
  res.sendFile(absolute);
});
app.get("/api/files/:id/download", auth, (req, res) => {
  const f = db.prepare("SELECT * FROM files WHERE id=?").get(req.params.id);
  if (!f || !canAccessFile(req.user.id, f))
    return res
      .status(403)
      .json({ error: "Você não tem permissão para acessar este arquivo." });
  const absolute = path.join(UPLOAD_DIR, f.stored_name);
  if (!fs.existsSync(absolute))
    return res
      .status(404)
      .json({ error: "Arquivo não está disponível no servidor." });
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type("application/octet-stream").download(absolute, f.original_name);
});
app.get("/api/users/:username/files", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const u = db
    .prepare("SELECT * FROM users WHERE username=?")
    .get(req.params.username.toLowerCase());
  if (!u || !canSeeUser(req.user.id, u.id))
    return res.status(404).json({ error: "Perfil não encontrado." });
  const rows = db
    .prepare("SELECT * FROM files WHERE owner_id=? ORDER BY created_at DESC")
    .all(u.id)
    .filter((f) => canAccessFile(req.user.id, f));
  res.set("Cache-Control", "private, no-store").json(rows.map(serializeFile));
});

// ---------- Messages ----------
db.exec("CREATE INDEX IF NOT EXISTS idx_messages_unread_inbox ON messages(receiver_id,sender_id) WHERE read_at IS NULL");
db.exec(`CREATE TABLE IF NOT EXISTS chat_pins (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id,contact_id)
);
CREATE TABLE IF NOT EXISTS chat_notification_mutes (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id,contact_id)
)`);
const chatPinExists = db.prepare("SELECT 1 FROM chat_pins WHERE owner_id=? AND contact_id=?");
const chatPinCount = db.prepare("SELECT COUNT(*) AS count FROM chat_pins WHERE owner_id=?");
const chatPinAdd = db.prepare("INSERT INTO chat_pins (owner_id,contact_id) VALUES (?,?)");
const chatPinRemove = db.prepare("DELETE FROM chat_pins WHERE owner_id=? AND contact_id=?");
const existingChatPair = db.prepare(`SELECT 1 FROM messages
  WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`);
const addChatPin = db.transaction((me, other) => {
  if (!existingChatPair.get(me, other, other, me)) return 404;
  if (chatPinExists.get(me, other)) return 204;
  if (chatPinCount.get(me).count >= 5) return 409;
  chatPinAdd.run(me, other);
  return 201;
});
import { installChatActions } from "./message-actions.js";
app.put("/api/conversations/:id/pin", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const me = req.user.id;
  const outcome = addChatPin.immediate(me, req.params.id);
  if (outcome === 404) return res.status(404).json({ error: "Conversa não encontrada." });
  if (outcome === 409) return res.status(409).json({ error: "Você pode fixar até 5 conversas. Desafixe uma para fixar outra." });
  if (outcome === 201) liveEvents.signal(me, "inbox");
  return res.sendStatus(204);
});
app.delete("/api/conversations/:id/pin", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (chatPinRemove.run(req.user.id, req.params.id).changes) liveEvents.signal(req.user.id, "inbox");
  return res.sendStatus(204);
});
const chatIsMuted = db.prepare("SELECT 1 FROM chat_notification_mutes WHERE owner_id=? AND contact_id=?");
const muteChat = db.prepare("INSERT OR IGNORE INTO chat_notification_mutes (owner_id,contact_id) VALUES (?,?)");
const unmuteChat = db.prepare("DELETE FROM chat_notification_mutes WHERE owner_id=? AND contact_id=?");
app.put("/api/conversations/:id/mute", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const me = req.user.id;
  const other = req.params.id;
  if (other === me || !existingChatPair.get(me, other, other, me))
    return res.status(404).json({ error: "Conversa não encontrada." });
  if (muteChat.run(me, other).changes) liveEvents.signal(me, "inbox");
  return res.sendStatus(204);
});
app.delete("/api/conversations/:id/mute", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (unmuteChat.run(req.user.id, req.params.id).changes) liveEvents.signal(req.user.id, "inbox");
  return res.sendStatus(204);
});
const unreadConversations = db.prepare(`SELECT COUNT(DISTINCT sender_id) AS count FROM messages
  WHERE receiver_id=? AND sender_id<>receiver_id AND read_at IS NULL`);
app.get("/api/conversations/unread", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store").json(unreadConversations.get(req.user.id));
});
app.get("/api/conversations", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  chatActions.delivered(req.user.id);
  const rows = db.prepare(`SELECT u.id,u.name,u.username,u.avatar_url,
    v.archived,v.wallpaper,(p.contact_id IS NOT NULL) AS pinned,
    (m.contact_id IS NOT NULL) AS muted,
    (SELECT CASE WHEN m2.deleted_at IS NOT NULL OR m2.expires_at<=@now OR
        EXISTS (SELECT 1 FROM chat_marks k WHERE k.owner_id=@me AND k.message_id=m2.id AND k.hidden=1)
        THEN 'Mensagem removida' WHEN EXISTS (SELECT 1 FROM chat_sealed WHERE message_id=m2.id)
        THEN 'Mensagem protegida' WHEN m2.text='' THEN 'Enviou um anexo' ELSE m2.text END FROM messages m2
      WHERE (m2.sender_id=u.id AND m2.receiver_id=@me) OR (m2.sender_id=@me AND m2.receiver_id=u.id)
      ORDER BY m2.created_at DESC,m2.rowid DESC LIMIT 1) lastText,
    (SELECT created_at FROM messages m3 WHERE (m3.sender_id=u.id AND m3.receiver_id=@me)
      OR (m3.sender_id=@me AND m3.receiver_id=u.id) ORDER BY m3.created_at DESC LIMIT 1) lastAt,
    (SELECT COUNT(*) FROM messages incoming WHERE incoming.sender_id=u.id
      AND incoming.receiver_id=@me AND incoming.sender_id<>@me AND incoming.read_at IS NULL) unreadCount
    FROM users u LEFT JOIN chat_view v ON v.owner_id=@me AND v.contact_id=u.id
    LEFT JOIN chat_pins p ON p.owner_id=@me AND p.contact_id=u.id
    LEFT JOIN chat_notification_mutes m ON m.owner_id=@me AND m.contact_id=u.id
    WHERE u.id IN (SELECT receiver_id FROM messages WHERE sender_id=@me
      UNION SELECT sender_id FROM messages WHERE receiver_id=@me)
    ORDER BY pinned DESC,p.rowid DESC,lastAt DESC,u.id`).all({ me: req.user.id, now: now() });
  res.json(rows.map((row) => ({ ...row, archived: Boolean(row.archived), pinned: Boolean(row.pinned), muted: Boolean(row.muted) })));
});
const canSendMessage = installMessagePrivacy(app, {
  db, auth, getUser, restriction, invalid, now,
  onChange: (userId) => liveEvents.signal(userId, "messages"),
});
const chatActions = installChatActions(app, { db, auth, uploadDir: UPLOAD_DIR, liveEvents, text, invalid, getUser,
  canSendMessage, now, id, restriction, serializeMessage, saveMessage: (...args) => sendChatMessage(...args), notify: notifyChat });
const messageReplies = createMessageReplies(db);

const insertChatMessage = db.prepare(
  "INSERT INTO messages (id,sender_id,receiver_id,text,created_at,reply_to_id) VALUES (@id,@sender_id,@receiver_id,@text,@created_at,@replyId)",
);
const sendChatMessage = db.transaction((message, replyId, fileId) => {
  if (fileId !== null && !messageAttachments.owns(fileId, message.sender_id)) return false;
  insertChatMessage.run({ ...message, replyId });
  if (fileId !== null) messageAttachments.add(message.id, fileId);
  return true;
});
const messageAttachments = installMessageAttachments(app, { db, auth, uploadDir: UPLOAD_DIR, liveEvents, getUser, text, invalid,
  onRevoke: (a,b) => chatActions.changed(a,b) });
function serializeMessage(row, me = row.sender_id) {
  const message = chatActions.describe(row, me);
  if (message.removed) return message;
  return messageAttachments.withAttachment(messageReplies.withReply(message, me));
}
const chatOriginal = db.prepare(`SELECT id,sender_id,text,created_at FROM messages WHERE id=? AND deleted_at IS NULL
  AND (expires_at IS NULL OR expires_at>?)
  AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
app.get("/api/messages/:userId/original/:messageId", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const me = req.user.id;
  const { userId: other, messageId } = req.params;
  const row = !chatActions.hidden(me,messageId) && chatOriginal.get(messageId, now(), me, other, other, me);
  if (!row) return res.status(404).json({ error: "A mensagem original não está disponível nesta conversa." });
  const file = messageAttachments.withAttachment(row).attachment;
  return res.json({ ...row, ...(file && { attachment: file.unavailable ? { unavailable: true } : { name: file.name } }) });
});
installMessagePages(app, { db, auth, getUser, invalid, now, serializeMessage, revision: chatActions.revision,
  onRead: (userId, other) => {
    chatActions.changed(userId, other);
    liveEvents.signal(userId, "inbox");
    if (userId !== other) liveEvents.signal(other, "messages");
  },
});
installMessageSearch(app, { db, auth, getUser, text, invalid });
function prepareChatMessage(req, res) {
  const to = text(req.body?.to, "Destinatário", 100, { required: true });
  const messageText = bodyText(req.body || {}, "text", "", "Mensagem", 5000);
  const other = getUser(to);
  if (!other) {
    res.status(400).json({ error: "Destinatário e mensagem são obrigatórios." });
    return null;
  }
  const replyId = req.body.replyToId;
  let replyTo = null;
  if (replyId !== undefined && replyId !== null) {
    if (typeof replyId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(replyId) ||
        !(replyTo = messageReplies.find(replyId, req.user.id, other.id))) {
      res.status(400).json({ code: "MESSAGE_REPLY_INVALID", error: "Só dá para responder a mensagens desta conversa." });
      return null;
    }
  }
  return { other, replyTo, message: {
    id: id(), sender_id: req.user.id, receiver_id: other.id, text: messageText,
    created_at: now(), read_at: null,
  } };
}
function chatSendAllowed(req, res, other) {
  if (canSendMessage(req.user.id, other)) return true;
  res.status(403).json({ code: "MESSAGE_UNAVAILABLE", error: "Esta conversa não está aceitando novas mensagens." });
  return false;
}
function notifyChat(message) {
  if (!chatIsMuted.get(message.receiver_id, message.sender_id))
    createNotification(message.receiver_id, message.sender_id, "message", "enviou uma mensagem.");
  for (const person of new Set([message.receiver_id, message.sender_id])) liveEvents.signal(person, "messages");
}
function chatMessageSent({ message, replyTo }, res) {
  notifyChat(message);
  res.status(201).json(serializeMessage({...message, reply_to_id: replyTo?.id}));
}
db.exec(`CREATE TABLE IF NOT EXISTS chat_send_receipts (
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  send_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  PRIMARY KEY(sender_id,send_key)
);
CREATE INDEX IF NOT EXISTS idx_chat_send_message ON chat_send_receipts(message_id)`);
const chatSendReceipt = db.prepare(`SELECT r.payload_hash, m.* FROM chat_send_receipts r
  JOIN messages m ON m.id=r.message_id AND m.sender_id=r.sender_id
  WHERE r.sender_id=? AND r.send_key=?`);
const addChatSendReceipt = db.prepare("INSERT INTO chat_send_receipts(sender_id,send_key,payload_hash,message_id) VALUES (?,?,?,?)");
const sendChatOnce = db.transaction((message, replyId, fileId, key, ttl) => {
  const fingerprint = key && crypto.createHash("sha256")
    .update(JSON.stringify([message.receiver_id, message.text, replyId, fileId, ...(ttl ? [ttl] : [])])).digest("hex");
  const prior = key && chatSendReceipt.get(message.sender_id, key);
  if (prior) {
    const { payload_hash, ...row } = prior;
    return payload_hash === fingerprint ? { prior: row } : { conflict: true };
  }
  const wait = message.receiver_id !== message.sender_id && repetitionDelay(message.sender_id, message.text);
  if (wait) return { wait };
  if (!sendChatMessage(message, replyId, fileId)) return { missingFile: true };
  if (ttl) {
    message.expires_at = new Date(Date.now() + ttl*1000).toISOString();
    db.prepare("UPDATE messages SET expires_at=? WHERE id=?").run(message.expires_at,message.id);
  }
  if (key) addChatSendReceipt.run(message.sender_id, key, fingerprint, message.id);
  return {};
});
app.post("/api/messages", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const key = req.get("X-Message-Key");
  if (key !== undefined && !/^[a-f0-9]{32}$/.test(key))
    throw invalid("Identificador de envio inválido.");
  const fileId = req.body?.attachmentFileId ?? null;
  if (fileId !== null && (typeof fileId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)))
    throw invalid("Arquivo inválido.");
  const prepared = prepareChatMessage(req, res);
  if (!prepared) return;
  if (!prepared.message.text && fileId === null) throw invalid("Escreva uma mensagem ou escolha um arquivo.");
  if (!chatSendAllowed(req, res, prepared.other)) return;
  const ttl = req.body.ttl ?? 0;
  if (![0,60,3600,86400].includes(ttl) || (ttl && (fileId || prepared.replyTo))) throw invalid("Envie texto simples para usar o temporizador.");
  const result = sendChatOnce.immediate(prepared.message, prepared.replyTo?.id ?? null, fileId, key, ttl);
  if (result.conflict)
    return res.status(409).json({ error: "Esse envio já foi concluído com outra mensagem. Confira a conversa." });
  if (result.wait) return rejectRepeated(res, result.wait);
  if (result.missingFile)
    return res.status(404).json({ error: "Arquivo não encontrado entre os teus arquivos." });
  if (result.prior) return res.json(serializeMessage(result.prior));
  chatMessageSent(prepared, res);
});

db.exec(`CREATE TABLE IF NOT EXISTS chat_upload_receipts (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  upload_key TEXT NOT NULL,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  PRIMARY KEY(owner_id,upload_key)
);
CREATE INDEX IF NOT EXISTS idx_chat_upload_message ON chat_upload_receipts(message_id)`);
const chatUploadReceipt = db.prepare(`SELECT m.* FROM chat_upload_receipts r
  JOIN messages m ON m.id=r.message_id AND m.sender_id=r.owner_id
  WHERE r.owner_id=? AND r.upload_key=?`);
const addChatUploadReceipt = db.prepare("INSERT INTO chat_upload_receipts(owner_id,upload_key,message_id) VALUES (?,?,?)");
const sendNewChatFile = db.transaction((prepared, file, key, temporary, savedPath) => {
  const prior = chatUploadReceipt.get(file.owner_id, key);
  if (prior) return prior;
  if (!temporary) insertFile(file);
  if (!sendChatMessage(prepared.message, prepared.replyTo?.id ?? null, temporary ? null : file.id)) throw new Error("Anexo não foi gravado.");
  if (temporary) savedPath.value = chatActions.once.store(prepared.message,file,savedPath.value);
  addChatUploadReceipt.run(file.owner_id, key, prepared.message.id);
  return null;
});
app.post("/api/messages/upload", auth, (req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (!/^[a-f0-9]{32}$/.test(req.get("X-Upload-Key") || "")) return next(invalid("Identificador de envio inválido."));
  next();
}, upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Selecione um arquivo do aparelho." });
  let committed = false;
  const savedPath = { value: req.file.path };
  try {
    const temporary = req.body.once === "1";
    if (req.body.once !== undefined && !temporary) throw invalid("Modo de envio inválido.");
    const verified = await verifyUpload(req.file);
    const prepared = prepareChatMessage(req, res);
    if (!prepared || !chatSendAllowed(req, res, prepared.other)) return;
    const file = {
      id: id(), owner_id: req.user.id,
      original_name: text(req.file.originalname, "Nome do arquivo", 255, { required: true }),
      stored_name: req.file.filename, mime_type: verified.mimetype, size_bytes: verified.size, sha256: verified.sha256,
      visibility: "private", folder: "", description: "", tags: "", created_at: now(),
    };
    const prior = sendNewChatFile.immediate(prepared, file, req.get("X-Upload-Key"), temporary, savedPath);
    if (prior) {
      if (temporary !== chatActions.once.exists(prior.id) || prior.receiver_id !== prepared.other.id || prior.text !== prepared.message.text ||
          prior.reply_to_id !== (prepared.replyTo?.id ?? null))
        return res.status(409).json({ error: "Esse envio já foi concluído com outra mensagem. Confira a conversa." });
      return res.json(serializeMessage(prior));
    }
    committed = true;
    chatMessageSent(prepared, res);
  } finally {
    if (!committed) fs.rmSync(savedPath.value, { force: true });
  }
});

// ---------- Notifications / map ----------
function notificationTarget(row) {
  const space = /^space:([a-zA-Z0-9_-]{1,100})$/.exec(row.link || "");
  if (space && row.type === "message") return {kind:"space", id:space[1]};
  if (["like", "comment", "repost"].includes(row.type)) {
    const pattern = row.type === "comment"
      ? /^post:([a-zA-Z0-9_-]{1,100})(?::comment:([a-zA-Z0-9_-]{1,100}))?$/
      : /^post:([a-zA-Z0-9_-]{1,100})$/;
    const match = pattern.exec(row.link || "");
    return match ? { kind: "post", id: match[1], comments: row.type === "comment",
      ...(match[2] ? { commentId: match[2] } : {}) } : null;
  }
  if (row.type === "message" && row.actor_id && row.username)
    return { kind: "chat", person: { id: row.actor_id, name: row.name, username: row.username } };
  if (row.type === "follow" && row.username)
    return { kind: "profile", person: { name: row.name, username: row.username } };
  return null;
}
const notificationPageSize = 50;
db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_archive ON notifications(user_id,created_at DESC,id DESC);
  CREATE INDEX IF NOT EXISTS idx_notifications_unread_count ON notifications(user_id) WHERE read_at IS NULL`);
const countUnreadNotifications = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE user_id=? AND read_at IS NULL");
const notificationBoundary = db.prepare("SELECT id,created_at FROM notifications WHERE user_id=? AND id=?");
const notificationPage = (older) => db.prepare(`SELECT n.*,u.name,u.username FROM notifications n
  LEFT JOIN users u ON u.id=n.actor_id WHERE n.user_id=?
  ${older ? "AND (n.created_at,n.id)<(?,?)" : ""} ORDER BY n.created_at DESC,n.id DESC LIMIT ?`);
const newestNotifications = notificationPage(false);
const previousNotifications = notificationPage(true);
app.get("/api/notifications", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { before } = req.query;
  let rows;
  if (before === undefined) {
    rows = newestNotifications.all(req.user.id, notificationPageSize + 1);
    res.set("X-Notifications-Unread", String(countUnreadNotifications.get(req.user.id).count));
  } else {
    const anchor = typeof before === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(before)
      && notificationBoundary.get(req.user.id, before);
    if (!anchor) throw invalid("Página de notificações inválida.");
    rows = previousNotifications.all(req.user.id, anchor.created_at, anchor.id, notificationPageSize + 1);
  }
  const hasMore = rows.length > notificationPageSize;
  if (hasMore) rows.pop();
  if (hasMore) res.set("X-Next-Cursor", rows.at(-1).id);
  res.json(
    rows.map((n) => ({
      id: n.id,
      type: n.type,
      message: n.message,
      link: n.link,
      target: notificationTarget(n),
      read: !!n.read_at,
      createdAt: n.created_at,
      actor: n.actor_id ? { name: n.name, username: n.username } : null,
    })),
  );
});
const readNotification = db.prepare(`UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL`);
const ownNotification = db.prepare("SELECT 1 FROM notifications WHERE id=? AND user_id=?");
app.put("/api/notifications/:id/read", auth, (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const args = [req.params.id, req.user.id];
  const updated = readNotification.run(now(), ...args);
  if (updated.changes) liveEvents.signal(req.user.id, "notifications");
  else if (!ownNotification.get(...args)) return res.status(404).json({ error: "Notificação não encontrada." });
  return res.json({ read: true });
});
app.post("/api/notifications/read", auth, (req, res) => {
  db.prepare(
    "UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",
  ).run(now(), req.user.id);
  liveEvents.signal(req.user.id, "notifications");
  res.json({ ok: true });
});
installAssistant(app,{db,auth,moveOwnedFiles,vault:fields,invalid,text,uploadDir:UPLOAD_DIR,identity,accounts});
installSpaces(app, {db,auth,accounts,repetitionDelay,canAccessFile,canSendMessage,notify:createNotification,invalid,text,uploadDir:UPLOAD_DIR});
installErasure(app,{db,auth,accounts,uploadDir:UPLOAD_DIR});
installNearby(app, { db, auth, invalid, restriction });
installAccountExport(app, { db, auth, now, readNotificationPreferences: notificationPreferences.read, readProfilePin });

app.use("/api", (req, res) =>
  res.status(404).json({ error: "Rota não encontrada." }),
);

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ error: "JSON inválido." });
  if (err.type === "entity.too.large")
    return res.status(413).json({ error: "Requisição muito grande." });
  if (err.status === 400) return res.status(400).json({ error: err.message });
  if (err instanceof multer.MulterError)
    return res.status(400).json({
      error:
        err.code === "LIMIT_FILE_SIZE"
          ? "Arquivo muito grande. Limite: 50 MB."
          : err.message,
    });
  if (err.status === 416) return res.status(416).end();
  console.error(JSON.stringify({event:"internal_error",code:err.code || err.name}));
  res.status(500).json({ error: "Erro interno do servidor." });
});
const closeEvents = liveEvents.closeAll;
export { app, db, bindLive, closeEvents };
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const server = app.listen(PORT, () =>
    console.log(
      `DataTree API 2.0 rodando em http://localhost:${server.address().port}`,
    ),
  );
  bindLive(server);
  const shutdown = () => {
    closeEvents();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
