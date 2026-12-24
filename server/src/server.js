import { protectModeration } from "./security/moderation-fields.js";
import { localizeErrors } from "./i18n/errors.js";
import { installMinorSafeguards, minorStatus, protectedContactPolicy } from "./security/minors.js";
import { installOperations } from "./operations.js";
import { installErasure } from "./security/erasure.js";
import { installAssistant } from "./ai/assistant.js";
import { installNotificationDelivery, installNotificationInbox } from "./notifications.js";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { migrate } from "./migrations.js";
import { installAccounts } from "./security/accounts.js";
import { createRepetitionFilter } from "./security/spam.js";
import { installTransport, limiter } from "./security/transport.js";
import { protectResumes } from "./security/resume-fields.js";
import { protectCards } from "./security/card-fields.js";
import { bindFieldKey } from "./security/rotate-fields.js";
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
import { installIdentity } from "./profile-identity.js";
import { createLiveEvents } from "./events.js";
import { installSearch } from "./search.js";
import { installNearby } from "./nearby.js";
import { installCredentials } from "./security/credentials.js";
import { installFeed, commentVisibility } from "./feed.js";
import { migrateMessageBlocks } from "./message-privacy.js";
import { installAccountExport } from "./account-export.js";
import { migrateModeration, permissions, restriction, canModerate } from "./moderation.js";
import { installProfileRoutes } from "./routes-profiles.js";
import { installPostRoutes } from "./routes-posts.js";
import { installFileRoutes } from "./routes-files.js";
import { installMessageRoutes } from "./routes-messages.js";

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
const fields = vault(process.env.FIELD_SECRET || JWT_SECRET);
bindFieldKey(db,fields);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", exposedHeaders: ["X-Chat-Revision", "X-Next-Cursor", "X-Latest-Cursor", "X-Feed-Head", "X-Messages-Read", "X-Notifications-Unread"] }));
app.use("/api",localizeErrors);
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
const cardFields = protectCards(db,fields);
const resumes = protectResumes(db,fields);
const penalties = protectModeration(db,fields);
function accountRestriction(user) {
  const blocked=restriction(user);
  if (blocked) blocked.reason=penalties.read(user.id);
  return blocked;
}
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
        city: row.city && (row.id === viewerId || !isMinor(row.id)) ? row.city : "",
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
const { createNotification, readPreferences } = installNotificationDelivery(app, {
  db, auth, invalid, secret: JWT_SECRET, liveEvents, id, now,
  blocked: (recipient, actor) => identity.blocked(recipient, actor),
  protectedContact: (recipient, actor) => protectedContact(recipient,actor),
  restricted: (recipient, actor) => feed.restricted(recipient, actor),
});

const identity = installIdentity(app, { resumes, db, auth, text, invalid, now, getUser, isFollowing, restriction, createNotification });

const isMinor = minorStatus(db);
const protectedContact = protectedContactPolicy(db,isMinor);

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
  const blocked = accountRestriction(req.account);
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

const sendSession = (res, user, token) => res.json({
  token, user: { ...userWithStats(user, user.id), email: user.email, identity: identity.read(user) }
});
const accounts = installAccounts(app, {
  db, auth, secret: JWT_SECRET, vault: fields, getUser, restriction: accountRestriction, invalid, respond: sendSession,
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

installCredentials(app, { db, accounts, respond: sendSession, id, now, text, invalid });

installProfileRoutes(app, { cardFields, vault: fields, penalties,
  db, invalid, text, bodyText, webUrl, now, id, bool, publicUser,
  getUser, isFollowing, canSeeUser, createNotification, identity,
  auth, userWithStats
});

migrateMessageBlocks(db);
const feed = installFeed(app, { db, auth, invalid, now, text, canAccessFile, serializeFile, createNotification, vault: fields });
function canViewPost(viewerId, post) {
  return !!post && !!feed.find(viewerId, post.id);
}
installSearch(app, { db, auth, invalid });

const { readProfilePin, readPostDraft, readBookmarkCollections } = installPostRoutes(app, {
  db, invalid, text, bodyText, now, id, getUser, canSeeUser, canAccessFile,
  createNotification, repetitionDelay, auth, serializePage, serializePost,
  feed, canViewPost, vault:fields
});

const { insertFile, moveOwnedFiles, documents } = installFileRoutes(app, {
  UPLOAD_DIR, liveEvents, db, invalid, text, bodyText, now, id, getUser,
  canSeeUser, canAccessFile, auth, upload, accounts, vault:fields, serializeFile
});

const { canSendMessage } = installMessageRoutes(app, {
  UPLOAD_DIR, liveEvents, db, invalid, text, bodyText, now, id, getUser,
  createNotification, repetitionDelay, auth, upload, insertFile, vault:fields
});

installNotificationInbox(app, { db, auth, now, liveEvents, invalid });
installAssistant(app,{db,auth,documents,moveOwnedFiles,vault:fields,invalid,text,uploadDir:UPLOAD_DIR,identity,accounts});
installSpaces(app, {db,vault:fields,auth,accounts,repetitionDelay,canAccessFile,canSendMessage,notify:createNotification,invalid,text,uploadDir:UPLOAD_DIR});
installErasure(app,{db,auth,accounts,uploadDir:UPLOAD_DIR});
installNearby(app, { resumes, db, auth, invalid, restriction });
installMinorSafeguards(db);
installAccountExport(app, { resumes, cardFields, db, auth, now, readNotificationPreferences: readPreferences, readProfilePin, readPostDraft,
  readBookmarkCollections, readFeedFilters: feed.readFilters });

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
