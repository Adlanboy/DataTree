import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import { mediaBytes } from "../test-helpers/media.js";

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "datatree-test-"));
process.env.DATA_DIR = path.join(temporary, "data");
process.env.UPLOAD_DIR = path.join(temporary, "uploads");
process.env.JWT_SECRET = "datatree-regression-tests-only";
let server, db, base, owner, viewer, stranger, dev, staff;
async function call(
  route,
  { session, method = "GET", body, rawBody, headers = {} } = {},
) {
  if (session) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined || rawBody !== undefined)
    headers["Content-Type"] = "application/json";
  const response = await fetch(`${base}/api${route}`, {
    method,
    headers,
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const data =
    response.status === 204
      ? null
      : response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : await response.text();
  return { status: response.status, data, headers: response.headers };
}
async function register(username) {
  const response = await call("/auth/register", {
    method: "POST",
    body: {
      name: username,
      username,
      email: `${username}@example.com`,
      password: "secret123",
    },
  });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data;
}
async function upload(
  session,
  visibility = "private",
  type = "text/plain",
  name,
) {
  const form = new FormData();
  form.append(
    "file",
    new Blob([mediaBytes[type] ?? "file contents"], { type }),
    name || (type === "image/png" ? "image.png" : "report.txt"),
  );
  form.append("visibility", visibility);
  const response = await fetch(`${base}/api/files/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.token}` },
    body: form,
  });
  return { status: response.status, data: await response.json() };
}
before(async () => {
  const application = await import("../src/server.js");
  db = application.db;
  server = application.app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  owner = await register("owner");
  viewer = await register("viewer");
  stranger = await register("stranger");
  dev = await register("testdev");
  staff = await register("teststaff");
  db.prepare("UPDATE users SET account_role='dev' WHERE id=?").run(dev.user.id);
  db.prepare("UPDATE users SET account_role='staff' WHERE id=?").run(staff.user.id);
});
after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  db?.close();
  fs.rmSync(temporary, { recursive: true, force: true });
});

test("registration validates types, whitespace, email and bcrypt password limits", async () => {
  const valid = {
    name: "Test",
    username: "testuser",
    email: "testuser@example.com",
    password: "secret123",
  };
  for (const body of [
    { ...valid, name: "   " },
    { ...valid, email: "invalid" },
    { ...valid, password: 123456 },
    { ...valid, password: {} },
    { ...valid, password: "🔒".repeat(19) },
    { ...valid, username: [] },
    { ...valid, name: {} },
  ]) {
    const response = await call("/auth/register", { method: "POST", body });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  const duplicate = await call("/auth/register", {
    method: "POST",
    body: { ...valid, email: "  OWNER@EXAMPLE.COM  " },
  });
  assert.equal(duplicate.status, 409);
  const attempts = await Promise.all(
    [1, 2].map(() => call("/auth/register", { method: "POST", body: valid })),
  );
  assert.deepEqual(attempts.map((result) => result.status).sort(), [201, 409]);
});

test("login normalizes email and rejects malformed credentials", async () => {
  const response = await call("/auth/login", {
    method: "POST",
    body: { email: "  OWNER@EXAMPLE.COM ", password: "secret123" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.user.email, "owner@example.com");
  assert.deepEqual(response.data.user, owner.user, "credential login and registration return the same profile");
  assert.notEqual(response.data.token, owner.token, "each login receives a new session");
  assert.equal(Object.hasOwn(response.data.user, "password_hash"), false);
  for (const password of [{}, 123456, "wrong", "a".repeat(73)])
    assert.equal(
      (
        await call("/auth/login", {
          method: "POST",
          body: { email: "owner@example.com", password },
        })
      ).status,
      401,
    );
});

test("JSON errors, oversized bodies and missing routes return appropriate JSON errors", async () => {
  for (const rawBody of ["{", "null", "[]"]) {
    const response = await call("/auth/register", { method: "POST", rawBody });
    assert.equal(response.status, 400);
    assert.equal(typeof response.data.error, "string");
  }
  const large = await call("/posts", {
    session: owner,
    method: "POST",
    body: { content: "a".repeat(2 * 1024 * 1024) },
  });
  assert.equal(large.status, 413);
  const missing = await call("/missing");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.data.error, "string");
});

test("protected routes reject missing, forged and deleted-user tokens", async () => {
  assert.equal((await call("/feed")).status, 401);
  const forged = {
    token: jwt.sign(
      { id: owner.user.id },
      "datatree-local-dev-secret-change-me",
    ),
  };
  assert.equal((await call("/feed", { session: forged })).status, 401);
  const removed = await register("removed");
  db.prepare("DELETE FROM users WHERE id=?").run(removed.user.id);
  assert.equal((await call("/feed", { session: removed })).status, 401);
});

test("profile updates validate types, preserve email and clear coordinates", async () => {
  for (const body of [
    { name: " " },
    { bio: {} },
    { latitude: 91 },
    { longitude: -181 },
    { latitude: "12" },
    { publicProfile: "false" },
    { website: "javascript:alert(1)" },
    { showOnMap: true },
  ]) {
    assert.equal(
      (await call("/me/profile", { session: owner, method: "PATCH", body }))
        .status,
      400,
      JSON.stringify(body),
    );
  }
  let response = await call("/me/profile", {
    session: owner,
    method: "PATCH",
    body: { latitude: -5.8, longitude: -35.2, showOnMap: true },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.email, "owner@example.com");
  assert(
    (await call("/map/nearby", { session: viewer, method: "POST",
      body: { latitude: -5.8, longitude: -35.2 } })).data.people.some(
      (user) => user.id === owner.user.id,
    ),
  );
  response = await call("/me/profile", {
    session: owner,
    method: "PATCH",
    body: { showOnMap: false, latitude: null, longitude: null },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.latitude, null);
  assert.equal(response.data.longitude, null);
  assert(
    !(await call("/map/nearby", { session: viewer, method: "POST",
      body: { latitude: -5.8, longitude: -35.2 } })).data.people.some(
      (user) => user.id === owner.user.id,
    ),
  );
});

test("coordinates remain private when map visibility is disabled", async () => {
  await call("/me/profile", {
    session: owner,
    method: "PATCH",
    body: { latitude: 12, longitude: 34 },
  });
  const profile = (await call("/users/owner", { session: viewer })).data;
  assert.equal(profile.latitude, null);
  assert.equal(profile.longitude, null);
  const self = (await call("/me", { session: owner })).data;
  assert.equal(self.latitude, 12);
});

test("private profiles hide posts and comments from followers and direct endpoints", async () => {
  const post = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { content: "Private post" },
    })
  ).data;
  assert.equal(
    (
      await call(`/users/${owner.user.id}/follow`, {
        session: viewer,
        method: "POST",
      })
    ).status,
    200,
  );
  await call(`/posts/${post.id}/comments`, {
    session: viewer,
    method: "POST",
    body: { text: "Old comment" },
  });
  await call("/me/profile", {
    session: owner,
    method: "PATCH",
    body: { publicProfile: false },
  });
  assert(
    !(await call("/feed", { session: viewer })).data.some(
      (item) => item.id === post.id,
    ),
  );
  for (const route of [
    `/users/owner`,
    `/users/owner/posts`,
    `/users/owner/files`,
    `/posts/${post.id}`,
    `/posts/${post.id}/comments`,
  ])
    assert.equal((await call(route, { session: viewer })).status, 404, route);
  for (const [route, body] of [
    [`/posts/${post.id}/like`, {}],
    [`/posts/${post.id}/comments`, { text: "No access" }],
  ])
    assert.equal(
      (await call(route, { session: viewer, method: "POST", body })).status,
      404,
    );
  assert.equal(
    (await call(`/posts/${post.id}`, { session: owner })).status,
    200,
  );
  const unfollow = await call(`/users/${owner.user.id}/follow`, {
    session: viewer,
    method: "POST",
  });
  assert.equal(unfollow.status, 200);
  assert.equal(unfollow.data.following, false);
  assert.equal(
    (
      await call(`/users/${owner.user.id}/follow`, {
        session: viewer,
        method: "POST",
      })
    ).status,
    404,
  );
  await call("/me/profile", {
    session: owner,
    method: "PATCH",
    body: { publicProfile: true },
  });
});

test("post and comment operations enforce validation, counts and ownership", async () => {
  for (const body of [
    { content: {} },
    { content: "x".repeat(5001) },
    { content: " " },
    { fileId: {} },
  ])
    assert.equal(
      (await call("/posts", { session: owner, method: "POST", body })).status,
      400,
    );
  const post = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { content: "Public post" },
    })
  ).data;
  let liked = await call(`/posts/${post.id}/like`, {
    session: viewer,
    method: "POST",
  });
  assert.equal(liked.data.likes, 1);
  assert.equal(liked.data.liked, true);
  liked = await call(`/posts/${post.id}/like`, {
    session: viewer,
    method: "POST",
  });
  assert.equal(liked.data.likes, 0);
  assert.equal(liked.data.liked, false);
  assert.equal(
    (
      await call(`/posts/${post.id}/comments`, {
        session: viewer,
        method: "POST",
        body: { text: {} },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(`/posts/${post.id}/comments`, {
        session: viewer,
        method: "POST",
        body: { text: "A comment" },
      })
    ).status,
    201,
  );
  assert.equal(
    (await call(`/posts/${post.id}/comments`, { session: viewer })).data[0].user
      .name,
    "viewer",
  );
  assert.equal(
    (await call(`/posts/${post.id}`, { session: viewer })).data.comments,
    1,
  );
  assert.equal(
    (await call(`/posts/${post.id}`, { session: viewer, method: "DELETE" }))
      .status,
    404,
  );
  assert.equal(
    (await call(`/posts/${post.id}`, { session: owner, method: "DELETE" }))
      .status,
    204,
  );
  assert.equal(
    (await call(`/posts/${post.id}/comments`, { session: viewer })).status,
    404,
  );
});

test("profile posts include older posts outside the global feed limit", async () => {
  const older = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { content: "Older post" },
    })
  ).data;
  db.prepare("UPDATE posts SET created_at=? WHERE id=?").run(
    "2000-01-01T00:00:00.000Z",
    older.id,
  );
  const insert = db.prepare(
    "INSERT INTO posts(id,author_id,content,created_at) VALUES(?,?,?,?)",
  );
  for (let i = 0; i < 55; i++)
    insert.run(
      `recent-${i}`,
      stranger.user.id,
      `Recent ${i}`,
      new Date().toISOString(),
    );
  assert.equal((await call("/feed", { session: viewer })).data.length, 50);
  assert(
    !(await call("/feed", { session: viewer })).data.some(
      (post) => post.id === older.id,
    ),
  );
  assert(
    (await call("/users/owner/posts", { session: viewer })).data.some(
      (post) => post.id === older.id,
    ),
  );
});

test("file permissions also protect attachment metadata and reflect follow changes", async () => {
  const file = (await upload(owner)).data;
  const post = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { content: "Attached file", fileId: file.id },
    })
  ).data;
  const publicPost = (await call(`/posts/${post.id}`, { session: viewer }))
    .data;
  assert.equal(publicPost.file, null);
  assert.equal(publicPost.fileUnavailable, true);
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: viewer })).status,
    403,
  );
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: owner })).data,
    "file contents",
  );
  await call(`/files/${file.id}`, {
    session: owner,
    method: "PATCH",
    body: { visibility: "followers" },
  });
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: viewer })).status,
    403,
  );
  await call(`/users/${owner.user.id}/follow`, {
    session: viewer,
    method: "POST",
  });
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: viewer })).status,
    200,
  );
  assert.equal(
    (await call(`/posts/${post.id}`, { session: viewer })).data.file.id,
    file.id,
  );
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: stranger })).status,
    403,
  );
  await call(`/files/${file.id}`, {
    session: owner,
    method: "PATCH",
    body: { visibility: "public" },
  });
  assert.equal(
    (await call(`/files/${file.id}/download`, { session: stranger })).status,
    200,
  );
  const preview = await call(`/files/${file.id}/preview`, { session: stranger });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data, { text: "file contents", truncated: false });
  const unsupported = await upload(owner, "private", "application/pdf");
  assert.equal(unsupported.status, 201);
  assert.equal((await call(unsupported.data.previewUrl.slice(4), { session: owner })).status, 415);
});

test("a prévia de áudio respeita privacidade e serve o arquivo sem cache", async () => {
  const sender = await register("audio-privado-remetente");
  const reader = await register("audio-privado-leitor");
  const uploaded = await upload(sender, "private", "audio/wav", "Nota falada.wav");
  assert.equal(uploaded.status, 201);
  const file = uploaded.data;
  const preview = (session) => call(file.previewUrl.slice(4), { session });
  assert.equal((await preview()).status, 401);
  assert.equal((await preview(reader)).status, 403);
  const result = await preview(sender);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "audio/wav");
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  assert.match(result.headers.get("content-security-policy"), /sandbox/);
  assert.equal(result.data, mediaBytes["audio/wav"].toString());
  await call(`/files/${file.id}`, { session: sender, method: "PATCH", body: { visibility: "public" } });
  assert.equal((await preview(reader)).status, 200);
  await call(`/files/${file.id}`, { session: sender, method: "PATCH", body: { visibility: "private" } });
  assert.equal((await preview(reader)).status, 403);
});

test("uploads reject invalid metadata without leaving orphaned files", async () => {
  const previous = fs.readdirSync(process.env.UPLOAD_DIR).sort();
  assert.equal((await upload(owner, "invalid")).status, 400);
  assert.deepEqual(fs.readdirSync(process.env.UPLOAD_DIR).sort(), previous);
  const file = (await upload(owner, "public", "image/png")).data;
  for (const body of [
    { name: " " },
    { name: "../invalid" },
    { name: "bad\nname" },
    { visibility: "invalid" },
    { folder: {} },
  ])
    assert.equal(
      (
        await call(`/files/${file.id}`, {
          session: owner,
          method: "PATCH",
          body,
        })
      ).status,
      400,
    );
  assert.equal(
    (
      await call(`/files/${file.id}`, {
        session: viewer,
        method: "PATCH",
        body: { name: "changed" },
      })
    ).status,
    404,
  );
  const preview = await call(`/files/${file.id}/preview`, { session: viewer });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("x-content-type-options"), "nosniff");
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.equal(
    (await call(`/files/${file.id}`, { session: viewer, method: "DELETE" }))
      .status,
    404,
  );
});

test("file deletion cleans attachments and removes otherwise empty posts", async () => {
  const file = (await upload(owner)).data;
  const withText = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { content: "Keep text", fileId: file.id },
    })
  ).data;
  const onlyFile = (
    await call("/posts", {
      session: owner,
      method: "POST",
      body: { fileId: file.id },
    })
  ).data;
  assert.equal(
    (await call(`/files/${file.id}`, { session: owner, method: "DELETE" }))
      .status,
    204,
  );
  const kept = (await call(`/posts/${withText.id}`, { session: owner })).data;
  assert.equal(kept.content, "Keep text");
  assert.equal(kept.file, null);
  assert.equal(
    (await call(`/posts/${onlyFile.id}`, { session: owner })).status,
    404,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM posts WHERE file_id=?").get(file.id).n,
    0,
  );
});

test("messages remain isolated to participants and notifications can be read", async () => {
  assert.equal(
    (
      await call("/messages", {
        session: owner,
        method: "POST",
        body: { to: viewer.user.id, text: {} },
      })
    ).status,
    400,
  );
  const sent = await call("/messages", {
    session: owner,
    method: "POST",
    body: { to: viewer.user.id, text: "Hello viewer" },
  });
  assert.equal(sent.status, 201);
  assert.equal(
    (await call(`/messages/${owner.user.id}`, { session: viewer })).data[0]
      .text,
    "Hello viewer",
  );
  assert.equal(
    (await call(`/messages/${owner.user.id}`, { session: stranger })).data
      .length,
    0,
  );
  const conversations = (await call("/conversations", { session: viewer }))
    .data;
  assert.equal(conversations[0].id, owner.user.id);
  assert.equal(conversations[0].lastText, "Hello viewer");
  assert(
    (await call("/notifications", { session: viewer })).data.some(
      (n) => n.type === "message" && !n.read,
    ),
  );
  await call("/notifications/read", { session: viewer, method: "POST" });
  assert(
    (await call("/notifications", { session: viewer })).data.every(
      (n) => n.read,
    ),
  );
});

test("uploads preserve accented, non-Latin and emoji filenames", async () => {
  for (const name of ["área-de-teste.txt", "日本語.txt", "🌳.txt", "50%.txt"]) {
    const file = await upload(owner, "private", "text/plain", name);
    assert.equal(file.status, 201);
    assert.equal(file.data.name, name);
    const downloaded = await call(`/files/${file.data.id}/download`, {
      session: owner,
    });
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.data, "file contents");
  }
});

test("titles cannot be acquired via registration, profile edits, or JWT role claims", async () => {
  const session = await register("titleuser");
  const edited = await call("/me/profile", { session, method: "PATCH", body: { role: "dev", title: "dev", account_role: "dev", permissions: { banUsers: true } } });
  assert.equal(edited.data.role, "dev");
  assert.equal(edited.data.title, "usuario");
  assert.equal(edited.data.permissions.banUsers, false);
  const spoofed = { token: jwt.sign({ ...jwt.decode(session.token), title: "dev", account_role: "dev" }, process.env.JWT_SECRET) };
  for (const route of ["/moderation/users", "/moderation/log"])
    assert.equal((await call(route, { session: spoofed })).status, 403);
  const registered = await call("/auth/register", { method: "POST", body: {
    name: "Spoof", username: "spoof", email: "spoof@example.com", password: "secret123", title: "dev", account_role: "dev",
  } });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.user.title, "usuario");
  const realDev = (await call("/me", { session: dev })).data;
  assert.equal(realDev.title, "dev");
  assert.equal(realDev.permissions.manageStaff, true);
});

test("only dev grants and revokes staff; revocation takes effect for existing sessions", async () => {
  const target = await register("promoteme");
  const route = `/moderation/users/${target.user.id}/title`;
  for (const session of [target, staff])
    assert.equal((await call(route, { session, method: "PATCH", body: { title: "staff", reason: "Equipe" } })).status, 403);
  assert.equal((await call(route, { session: dev, method: "PATCH", body: { title: "dev", reason: "Escalar" } })).status, 400);
  assert.equal((await call(route, { session: dev, method: "PATCH", body: { title: "staff", reason: "" } })).status, 400);
  let response = await call(route, { session: dev, method: "PATCH", body: { title: "staff", reason: "Nova equipe" } });
  assert.equal(response.data.title, "staff");
  assert.equal((await call("/moderation/users", { session: target })).status, 200);
  response = await call(route, { session: dev, method: "PATCH", body: { title: "usuario", reason: "Fim da função" } });
  assert.equal(response.data.title, "usuario");
  assert.equal((await call("/moderation/users", { session: target })).status, 403);
  assert.equal((await call(`/moderation/users/${dev.user.id}/title`, { session: dev, method: "PATCH", body: { title: "usuario", reason: "Self" } })).status, 403);
});

test("staff suspends users; penalties block login and existing tokens, expire and can be cleared", async () => {
  const target = await register("suspendme");
  const route = `/moderation/users/${target.user.id}/penalty`;
  for (const days of [0, -1, 366, 1.5, "3", null])
    assert.equal((await call(route, { session: staff, method: "POST", body: { action: "suspend", days, reason: "Regra" } })).status, 400);
  for (const session of [target, stranger])
    assert.equal((await call(route, { session, method: "POST", body: { action: "suspend", days: 3, reason: "Regra" } })).status, 403);
  const result = await call(route, { session: staff, method: "POST", body: { action: "suspend", days: 3, reason: "Violação" } });
  assert.equal(result.status, 200);
  assert.equal(result.data.penaltyReason,"Violação");
  assert.equal(db.prepare("SELECT penalty_reason FROM users WHERE id=?").get(target.user.id).penalty_reason,"");
  const audit=db.prepare("SELECT * FROM moderation_log WHERE target_id=? AND action='suspend'").get(target.user.id);
  assert.equal(audit.reason,"");
  assert.ok(audit.sealed);
  const visible=(await call("/moderation/log",{session:staff})).data.find(row=>row.id===audit.id);
  assert.equal(visible.reason,"3 dia(s): Violação");
  assert.equal(visible.sealed,undefined);
  assert(Math.abs(Date.parse(result.data.suspendedUntil) - Date.now() - 3 * 86400000) < 10000);
  for (const protectedRoute of ["/me", "/feed", "/videos", "/users/owner", "/files", "/notifications"]){
    const response = await call(protectedRoute, { session: target });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, "ACCOUNT_SUSPENDED");
    assert.equal(response.data.reason, "Violação");
  }
  assert.equal((await call("/posts", { session: target, method: "POST", body: { content: "Bloqueado" } })).status, 403);
  const login = await call("/auth/login", { method: "POST", body: { email: "suspendme@example.com", password: "secret123" } });
  assert.equal(login.data.code, "ACCOUNT_SUSPENDED");
  assert.equal(login.data.reason, "Violação");
  db.prepare("UPDATE users SET suspended_until=? WHERE id=?").run(new Date(Date.now() - 1000).toISOString(), target.user.id);
  assert.equal((await call("/me", { session: target })).status, 200);
  await call(route, { session: staff, method: "POST", body: { action: "suspend", days: 1, reason: "Regra" } });
  assert.equal((await call(route, { session: staff, method: "POST", body: { action: "clear", reason: "Revisão" } })).status, 200);
  assert.equal((await call("/me", { session: target })).status, 200);
  assert.equal(db.prepare("SELECT 1 FROM penalty_fields WHERE user_id=?").get(target.user.id),undefined);
  for (const account of [staff, dev])
    assert.equal((await call(`/moderation/users/${account.user.id}/penalty`, { session: staff, method: "POST", body: { action: "suspend", days: 1, reason: "Regra" } })).status, 403);
});

test("ban and unban require dev, including when staff attempts to overwrite a ban", async () => {
  const target = await register("banme");
  const route = `/moderation/users/${target.user.id}/penalty`;
  assert.equal((await call(route, { session: staff, method: "POST", body: { action: "ban", reason: "Regra" } })).status, 403);
  assert.equal((await call(route, { session: dev, method: "POST", body: { action: "ban", reason: "Violação grave" } })).status, 200);
  assert.equal((await call("/me", { session: target })).data.code, "ACCOUNT_BANNED");
  for (const action of ["clear", "suspend"])
    assert.equal((await call(route, { session: staff, method: "POST", body: { action, days: 1, reason: "Tentativa" } })).status, 403);
  const login = await call("/auth/login", { method: "POST", body: { email: "banme@example.com", password: "secret123" } });
  assert.equal(login.data.code, "ACCOUNT_BANNED");
  assert.equal((await call(route, { session: dev, method: "POST", body: { action: "clear", reason: "Recurso aceito" } })).status, 200);
  assert.equal((await call("/me", { session: target })).status, 200);
});

test("moderated posts disappear from every post endpoint and actions are audited", async () => {
  const author = await register("moderated");
  const file = (await upload(author, "public", "video/mp4", "clip.mp4")).data;
  const post = (await call("/posts", { session: author, method: "POST", body: { content: "Modere", fileId: file.id } })).data;
  const route = `/moderation/posts/${post.id}/remove`;
  assert.equal((await call(route, { session: viewer, method: "POST", body: { reason: "Regra" } })).status, 403);
  assert.equal((await call(route, { session: staff, method: "POST", body: { reason: "" } })).status, 400);
  assert.equal((await call(route, { session: staff, method: "POST", body: { reason: "Conteúdo removido" } })).status, 204);
  for (const path of [`/posts/${post.id}`, `/posts/${post.id}/comments`])
    assert.equal((await call(path, { session: viewer })).status, 404);
  for (const suffix of ["like", "repost", "comments"])
    assert.equal((await call(`/posts/${post.id}/${suffix}`, { session: viewer, method: "POST", body: { text: "Tentativa" } })).status, 404);
  assert(!(await call("/feed", { session: viewer })).data.some((p) => p.id === post.id));
  assert(!(await call("/videos", { session: viewer })).data.posts.some((p) => p.id === post.id));
  assert.equal((await call("/users/moderated/posts", { session: author })).data.length, 0);
  assert.equal((await call("/users/moderated", { session: viewer })).data.posts, 0);
  const history = (await call("/moderation/log", { session: dev })).data;
  assert(history.some((entry) => entry.action === "remove-post" && entry.post_id === post.id && entry.reason === "Conteúdo removido"));
  const devPost = (await call("/posts", { session: dev, method: "POST", body: { content: "Dev" } })).data;
  assert.equal((await call(`/moderation/posts/${devPost.id}/remove`, { session: staff, method: "POST", body: { reason: "Tentativa" } })).status, 403);
});

test("videos contain only accessible posted videos, paginate and respect file/profile privacy", async () => {
  const author = await register("videomaker");
  const video = (await upload(author, "public", "video/mp4", "public.mp4")).data;
  const privateVideo = (await upload(author, "private", "video/mp4", "private.mp4")).data;
  const followersVideo = (await upload(author, "followers", "video/webm", "followers.webm")).data;
  const image = (await upload(author, "public", "image/png")).data;
  const postIds = [];
  for (const file of [video, privateVideo, followersVideo, image])
    postIds.push((await call("/posts", { session: author, method: "POST", body: { content: file.name, fileId: file.id } })).data.id);
  const [publicId, privateId, followersId, imageId] = postIds;
  let result = (await call("/videos", { session: viewer })).data;
  assert(result.posts.some((post) => post.id === publicId));
  assert(!result.posts.some((post) => [privateId, followersId, imageId].includes(post.id)));
  assert.equal((await call(`/files/${video.id}/preview`, { session: viewer })).status, 200);
  assert.equal((await call(`/files/${privateVideo.id}/preview`, { session: viewer })).status, 403);
  const range = await call(`/files/${video.id}/preview`, { session: viewer, headers: { Range: "bytes=0-3" } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-type"), "video/mp4");
  await call(`/users/${author.user.id}/follow`, { session: viewer, method: "POST" });
  result = (await call("/videos", { session: viewer })).data;
  assert(result.posts.some((post) => post.id === followersId));
  const selfVideos = (await call("/videos", { session: author })).data.posts;
  assert(selfVideos.some((post) => post.id === privateId));
  await call("/me/profile", { session: author, method: "PATCH", body: { publicProfile: false } });
  assert(!(await call("/videos", { session: viewer })).data.posts.some((post) => post.author.id === author.user.id));
  await call("/me/profile", { session: author, method: "PATCH", body: { publicProfile: true } });
  for (let i = 0; i < 12; i++)
    await call("/posts", { session: author, method: "POST", body: { content: `Vídeo ${i}`, fileId: video.id } });
  const first = (await call("/videos", { session: viewer })).data;
  assert.equal(first.posts.length, 10);
  assert.equal(first.nextOffset, 10);
  const second = (await call(`/videos?offset=${first.nextOffset}`, { session: viewer })).data;
  assert(second.posts.length > 0);
  assert(!second.posts.some((post) => first.posts.some((p) => p.id === post.id)));
  for (const offset of ["-1", "a", "1.5"])
    assert.equal((await call(`/videos?offset=${offset}`, { session: viewer })).status, 400);
  const target = first.posts[0];
  const liked = await call(`/posts/${target.id}/like`, { session: viewer, method: "POST" });
  assert.equal(liked.data.liked, true);
  assert.equal((await call(`/posts/${target.id}/comments`, { session: viewer, method: "POST", body: { text: "Ótimo vídeo" } })).status, 201);
  assert.equal((await call(`/posts/${target.id}/repost`, { session: viewer, method: "POST" })).data.reposted, true);
  assert.equal((await call(`/posts/${target.id}`, { session: viewer })).data.reposts, 1);
  assert.equal((await call(`/posts/${target.id}`, { session: viewer })).data.reposted, true);
  assert.equal((await call(`/posts/${target.id}/repost`, { session: viewer, method: "POST" })).data.reposts, 0);
});

test("avatar escolhido no dispositivo é atualizado e removido junto do perfil", async () => {
  const person = await register("avatar-tester");
  const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAMAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCVgKQD/9k=";
  const patch = (body) => call("/me/profile", { session: person, method: "PATCH", body });
  const denied = await call("/me/profile", { method: "PATCH", body: { avatarImage: jpeg } });
  assert.equal(denied.status, 401);
  assert.equal((await patch({ avatarImage: "aW52YWxpZA==" })).status, 400);
  const update = await patch({ avatarImage: jpeg, bio: "Meu perfil" });
  assert.equal(update.status, 200);
  assert.equal(update.data.bio, "Meu perfil");
  const url = update.data.avatarUrl;
  assert.match(url, /^\/api\/avatars\/[a-f0-9]{32}$/);
  const picture = await fetch(base + url);
  assert.equal(picture.headers.get("content-type"), "image/jpeg");
  assert.equal(picture.headers.get("x-content-type-options"), "nosniff");
  assert.equal(Buffer.from(await picture.arrayBuffer()).toString("base64"), jpeg);
  assert.equal((await patch({ bio: "Sem trocar a foto" })).data.avatarUrl, url);
  assert.equal((await patch({ avatarUrl: "" })).data.avatarUrl, "");
  assert.equal((await fetch(base + url)).status, 404);
});

test("cartão é opt-in, não expõe dados do perfil e sai do ar quando o perfil fica privado", async () => {
  const person = await register("cartaoqa");
  const another = await register("cartao-outro");
  const changes = {
    title: "Portfólio QA", description: "Links de teste",
    theme: "floresta", published: false,
    links: [
      { label: "Projetos", url: "https://example.com/projetos" },
      { label: "Textos", url: "https://example.org/textos" },
    ],
  };
  const save = (body) => call("/me/card", { session: person, method: "PUT", body });
  const publicView = () => call("/public/cards/cartaoqa");
  assert.equal((await publicView()).status, 404);
  assert.equal((await call("/me/card", { method: "PUT", body: changes })).status, 401);
  const blank = await call("/me/card", { session: person });
  assert.equal(blank.data.published, false);
  assert.equal((await save(changes)).status, 200);
  assert.equal((await publicView()).status, 404);
  const nonHttps = { title: "Inválido", description: "", theme: "grafite", published: true, links: [{ label: "Site", url: "http://example.org" }] };
  assert.equal((await save(nonHttps)).status, 400);
  assert.equal((await save({ ...changes, links: [], published: true })).status, 400);
  assert.equal((await save({ ...changes, published: true })).status, 200);
  const visible = await publicView();
  assert.equal(visible.status, 200);
  assert.equal(visible.headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(visible.data).sort(), ["description", "links", "theme", "title", "username"]);
  assert.deepEqual(visible.data.links, changes.links);
  assert.equal((await call("/me/card/unpublish", { session: another, method: "POST" })).status, 200);
  assert.equal((await publicView()).status, 200);
  const offline = await call("/me/card/unpublish", { session: person, method: "POST" });
  assert.equal(offline.data.published, false);
  assert.deepEqual(offline.data.links, changes.links);
  assert.equal((await publicView()).status, 404);
  assert.equal((await save({ ...changes, published: true })).status, 200);
  const privacy = (publicProfile) => call("/me/profile", { session: person, method: "PATCH", body: { publicProfile } });
  assert.equal((await privacy(false)).status, 200);
  assert.equal((await publicView()).status, 404);
  assert.equal((await save({ ...changes, published: true })).status, 409);
  assert.equal((await privacy(true)).status, 200);
  assert.equal((await publicView()).status, 404, "mudar a privacidade não republica o cartão sozinho");
});

test("salvos pertencem à própria conta e não mudam a privacidade nem geram notificações", async () => {
  const author = await register("autor-salvos");
  const collector = await register("colecionador");
  const other = await register("outro-salvos");
  const attachment = await upload(author, "private");
  const created = await call("/posts", { session: author, method: "POST",
    body: { content: "Nota pública com anexo privado", fileId: attachment.data.id } });
  assert.equal(created.status, 201);
  const post = created.data.id;
  const bookmark = (session, method = "PUT") => call(`/posts/${post}/bookmark`, { session, method });
  assert.equal((await call("/bookmarks")).status, 401);
  assert.equal((await bookmark(null)).status, 401);
  assert.deepEqual((await bookmark(collector)).data, { bookmarked: true });
  assert.deepEqual((await bookmark(collector)).data, { bookmarked: true });
  const collection = await call("/bookmarks", { session: collector });
  assert.equal(collection.headers.get("cache-control"), "private, no-store");
  assert.equal(collection.data.nextCursor, null);
  assert.deepEqual(collection.data.posts.map((row) => row.id), [post]);
  assert.equal(collection.data.posts[0].file, null);
  assert.equal(collection.data.posts[0].fileUnavailable, true);
  assert.equal(collection.data.posts[0].bookmarked, true);
  assert.equal((await call(`/posts/${post}`, { session: other })).data.bookmarked, false);
  assert.deepEqual((await call("/bookmarks", { session: other })).data.posts, []);
  assert.deepEqual((await call("/notifications", { session: author })).data, []);
  await bookmark(other, "DELETE");
  assert.equal((await call("/bookmarks", { session: collector })).data.posts.length, 1);
  await call("/me/profile", { session: author, method: "PATCH", body: { publicProfile: false } });
  assert.deepEqual((await call("/bookmarks", { session: collector })).data.posts, []);
  assert.equal((await bookmark(other)).status, 404);
  await bookmark(collector, "DELETE");
  await call("/me/profile", { session: author, method: "PATCH", body: { publicProfile: true } });
  assert.deepEqual((await call("/bookmarks", { session: collector })).data.posts, []);
  await bookmark(collector);
  await call(`/posts/${post}`, { session: author, method: "DELETE" });
  assert.deepEqual((await call("/bookmarks", { session: collector })).data.posts, []);
});

test("salvos usam um cursor estável mesmo quando um item da página anterior é removido", async () => {
  const person = await register("paginacao-salvos");
  const ids = [];
  for (let i = 0; i < 21; i++) {
    const created = await call("/posts", { session: person, method: "POST", body: { content: `Salvo ${i}` } });
    ids.push(created.data.id);
    const saved = await call(`/posts/${created.data.id}/bookmark`, { session: person, method: "PUT" });
    assert.equal(saved.status, 200);
  }
  const first = (await call("/bookmarks", { session: person })).data;
  assert.equal(first.posts.length, 20);
  assert.equal(typeof first.nextCursor, "string");
  await call(`/posts/${first.posts[19].id}/bookmark`, { session: person, method: "DELETE" });
  const last = (await call(`/bookmarks?before=${encodeURIComponent(first.nextCursor)}`, { session: person })).data;
  assert.equal(last.posts.length, 1);
  assert.ok(ids.includes(last.posts[0].id));
  assert.ok(!first.posts.some((post) => post.id === last.posts[0].id));
  assert.equal(last.nextCursor, null);
  assert.equal((await call("/bookmarks?before=invalido", { session: person })).status, 400);
});

test("eventos ao vivo só avisam as contas afetadas e não carregam o conteúdo", async () => {
  const sender = await register("evento-origem");
  const recipient = await register("evento-destino");
  const unrelated = await register("evento-outro");
  const controllers = [];
  async function stream(session) {
    const controller = new AbortController();
    controllers.push(controller);
    const response = await fetch(base + "/api/events", {
      headers: { Authorization: `Bearer ${session.token}` }, signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    assert.match(response.headers.get("cache-control"), /private.*no-store/);
    const reader = response.body.getReader();
    let buffer = "";
    const decoder = new TextDecoder();
    async function next() {
      while (!buffer.includes("\n\n")) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error("Conexão encerrada antes de receber evento");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      const boundary = buffer.indexOf("\n\n");
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      return frame;
    }
    assert.equal(await next(), ": ready");
    return next;
  }

  const watchdog = setTimeout(() => controllers.forEach((c) => c.abort()), 4500);
  try {
    assert.equal((await call("/events")).status, 401);
    const own = await stream(sender);
    const incoming = await stream(recipient);
    const strangerEvent = await stream(unrelated);
    const sent = await call("/messages", { session: sender, method: "POST",
      body: { to: recipient.user.id, text: "Só destinatário e remetente podem abrir esta conversa." } });
    assert.equal(sent.status, 201);
    assert.equal(await own(), "event: sync\ndata: messages");
    assert.equal(await incoming(), "event: sync\ndata: notifications");
    assert.equal(await incoming(), "event: sync\ndata: messages");
    assert.equal((await call("/notifications/read", { session: recipient, method: "POST" })).status, 200);
    assert.equal(await incoming(), "event: sync\ndata: notifications");
    const settings = await call("/me/notification-preferences", {
      session: recipient, method: "PATCH", body: { message: false },
    });
    assert.equal(settings.status, 200);
    assert.equal((await call("/messages", { session: sender, method: "POST",
      body: { to: recipient.user.id, text: "Chega ao chat mesmo sem aviso." } })).status, 201);
    assert.equal(await incoming(), "event: sync\ndata: messages", "um aviso silenciado não é sinalizado");
    assert.equal((await call(`/messages/${sender.user.id}`, { session: recipient })).status, 200);
    assert.equal(await incoming(), "event: sync\ndata: inbox");
    const otherNext = strangerEvent();
    const expectedSilence = Symbol("sem eventos da outra conta");
    assert.equal(await Promise.race([otherNext, new Promise((resolve) =>
      setTimeout(() => resolve(expectedSilence), 120),
    )]), expectedSilence);
    assert.equal((await call("/notifications/read", { session: unrelated, method: "POST" })).status, 200);
    assert.equal(await otherNext, "event: sync\ndata: notifications");
    controllers.at(-1).abort();
  } finally {
    clearTimeout(watchdog);
    controllers.forEach((controller) => controller.abort());
  }
});

test("busca por prefixo encontra nomes e conteúdo com acentos, sem revelar perfil ou vídeo privado", async () => {
  const writer = await register("autor-busca");
  const visitor = await register("leitor-busca");
  const another = await register("privado-busca");
  const patch = (session, body) => call("/me/profile", { session, method: "PATCH", body });
  const lookup = (query, session = visitor) => call(`/search?q=${encodeURIComponent(query)}`, { session });
  assert.equal((await call("/search?q=ana")).status, 401);
  assert.ok((await lookup("ana clara")).data.people.some((u) => u.username === "anaclara"), "perfis anteriores ao índice ficam pesquisáveis");
  assert.equal((await patch(writer, { name: "Álvaro Fotógrafo" })).status, 200);
  const people = await lookup("alva fotogra");
  assert.equal(people.headers.get("cache-control"), "private, no-store");
  assert.ok(people.data.people.some((u) => u.id === writer.user.id));
  assert.equal((await patch(writer, { name: "Álvaro Editor" })).status, 200);
  assert.equal((await lookup("fotogra")).data.people.length, 0);
  assert.ok((await lookup("alvaro edi")).data.people.some((u) => u.id === writer.user.id));

  const create = (session, body) => call("/posts", { session, method: "POST", body });
  const publicVideo = await upload(writer, "public", "video/webm", "video-publico.webm");
  const privateVideo = await upload(writer, "private", "video/webm", "video-privado.webm");
  const normal = await create(writer, { content: "Projetos da coleção botânica" });
  const video = await create(writer, { content: "Passeio pela coleção botânica", fileId: publicVideo.data.id });
  const privateAttachment = await create(writer, { content: "Bastidores da coleção botânica", fileId: privateVideo.data.id });
  const privatePost = await create(another, { content: "Detalhes restritos da coleção botânica" });
  assert.equal((await patch(another, { publicProfile: false })).status, 200);

  const search = (await lookup("COLECAO bota")).data;
  assert.deepEqual(search.videos.map((p) => p.id), [video.data.id]);
  assert.deepEqual(new Set(search.posts.map((p) => p.id)), new Set([normal.data.id, privateAttachment.data.id]));
  assert.ok(search.posts.every((p) => Object.keys(p).sort().join(",") === "author,excerpt,id,username"));
  assert.ok((await lookup("colecao bota", another)).data.posts.some((p) => p.id === privatePost.data.id));
  await call(`/posts/${normal.data.id}`, { session: writer, method: "DELETE" });
  assert.ok(!(await lookup("projetos colecao")).data.posts.some((p) => p.id === normal.data.id));
  await call(`/moderation/posts/${video.data.id}/remove`, { session: dev, method: "POST", body: { reason: "Teste da busca" } });
  assert.deepEqual((await lookup("passeio colecao")).data.videos, []);
  assert.deepEqual((await lookup("!?")).data, { people: [], posts: [], videos: [] });
});


test("descoberta usa somente faixas e não expõe coordenadas nem ativa a visibilidade de quem consulta", async () => {
  const resident = await register("perto-qa");
  const observer = await register("consulta-perto");
  const far = await register("longe-qa");
  const patch = (session, body) => call("/me/profile", { session, method: "PATCH", body });
  const nearby = (latitude, longitude, session = observer) =>
    call("/map/nearby", { session, method: "POST", body: { latitude, longitude } });
  await patch(resident, { latitude: -5.81234, longitude: -35.20734, showOnMap: true });
  await patch(far, { latitude: -9.3, longitude: -35.2, showOnMap: true });
  assert.equal((await nearby(-5.81, -35.21, null)).status, 401);
  assert.equal((await nearby("0", 0)).status, 400);
  assert.equal((await call("/map", { session: observer })).data.needsLocation, true);
  const found = await nearby(-5.81, -35.21);
  assert.equal(found.headers.get("cache-control"), "private, no-store");
  assert.equal(found.data.people.find((row) => row.id === resident.user.id).withinKm, 5);
  assert.ok(found.data.people.every((row) => Object.keys(row).sort().join(",") === "id,name,role,username,withinKm"));
  assert.ok(!found.data.people.some((row) => row.id === far.user.id));
  const publicProfile = (await call("/users/perto-qa", { session: observer })).data;
  assert.equal(publicProfile.latitude, null, "mesmo com participação ativa");
  assert.equal(publicProfile.longitude, null);
  const lookupAccount = (await call("/me", { session: observer })).data;
  assert.equal(lookupAccount.latitude, null);
  assert.equal(lookupAccount.showOnMap, false);
  await patch(resident, { publicProfile: false });
  await patch(resident, { publicProfile: true });
  assert.ok(!(await nearby(-5.81, -35.21)).data.people.some((row) => row.id === resident.user.id));
  await patch(resident, { latitude: 0, longitude: -179.987, showOnMap: true });
  const nearDateLine = await nearby(0, 179.99);
  assert.equal(nearDateLine.data.people.find((row) => row.id === resident.user.id).withinKm, 5);
});

test("repetir um envio não duplica o arquivo e a chave é isolada por conta", async () => {
  const a = await register("envio-repetido");
  const b = await register("envio-outra-conta");
  const key = "0123456789abcdef0123456789abcdef";
  const before = fs.readdirSync(process.env.UPLOAD_DIR).length;
  async function send(session, uploadKey, visibility = "private") {
    const body = new FormData();
    body.set("file", new Blob(["conteúdo"], { type: "text/plain" }), "teste-lote.txt");
    body.set("folder", "Faculdade");
    body.set("visibility", visibility);
    const response = await fetch(base + "/api/files/upload", {
      method: "POST", body, headers: { Authorization: `Bearer ${session.token}`, "X-Upload-Key": uploadKey },
    });
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await send(a, "invalid-key")).status, 400);
  assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, before);
  const first = await send(a, key);
  const repeated = await send(a, key, "public");
  assert.equal(first.status, 201);
  assert.equal(repeated.status, 200);
  assert.equal(first.data.id, repeated.data.id);
  assert.equal(repeated.data.visibility, "private", "uma repetição não altera a visibilidade");
  assert.equal((await call("/files", { session: a })).data.length, 1);
  assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, before + 1);
  const second = await send(b, key);
  assert.equal(second.status, 201);
  assert.notEqual(second.data.id, first.data.id);
  assert.equal((await call("/files", { session: b })).data.length, 1);
});

test("feed Seguindo mostra os próprios posts e as contas seguidas, sem expor perfis privados", async () => {
  const follower = await register("feed-seguidor");
  const followed = await register("feed-seguido");
  const other = await register("feed-outro");
  const post = async (session, content) => (await call("/posts", { session, method: "POST", body: { content } })).data;
  const a = await post(follower, "Meu conteúdo");
  const b = await post(followed, "Conta seguida");
  const c = await post(other, "Outra conta");
  const scope = (name) => call(`/feed?scope=${name}`, { session: follower });
  assert.equal((await scope("wrong")).status, 400);
  assert.deepEqual((await scope("following")).data.map((item) => item.id), [a.id]);
  assert.equal((await call(`/users/${followed.user.id}/follow`, { session: follower, method: "POST" })).status, 200);
  assert.equal((await call(`/posts/${c.id}/repost`, { session: followed, method: "POST" })).status, 200);
  const following = (await scope("following")).data;
  assert.deepEqual(new Set(following.map((item) => item.id)), new Set([a.id, b.id]));
  assert.ok((await scope("community")).data.some((item) => item.id === c.id));
  assert.equal((await call("/me/profile", { session: followed, method: "PATCH", body: { publicProfile: false } })).status, 200);
  assert.deepEqual((await scope("following")).data.map((item) => item.id), [a.id]);
});

test("cursor do feed carrega a próxima página sem duplicar após uma nova publicação", async () => {
  const session = await register("feed-paginacao");
  const insert = db.prepare("INSERT INTO posts(id,author_id,content,created_at) VALUES (?,?,?,?)");
  // One fixture transaction avoids blocking the HTTP event loop for 53 disk flushes.
  db.transaction(() => {
    for (let i = 0; i < 53; i++) insert.run(`feed-test-${String(i).padStart(2,"0")}`, session.user.id, "Teste de página", "2026-04-01T15:00:00.000Z");
  })();
  const first = await call("/feed?scope=following", { session });
  assert.equal(first.status, 200);
  assert.equal(first.data.length, 50);
  assert.equal(first.headers.get("cache-control"), "private, no-store");
  const cursor = first.headers.get("x-next-cursor");
  assert.ok(cursor);
  const old = await call("/feed?scope=following&before=nao-e-cursor", { session });
  assert.equal(old.status, 400);
  await call("/posts", { session, method: "POST", body: { content: "Um post mais novo" } });
  const last = await call(`/feed?scope=following&before=${encodeURIComponent(cursor)}`, { session });
  assert.deepEqual(last.data.map((item) => item.id), ["feed-test-02", "feed-test-01", "feed-test-00"]);
  assert.equal(last.headers.get("x-next-cursor"), null);
  assert.ok(!last.data.some((item) => first.data.some((oldItem) => oldItem.id === item.id)));
});

test("denúncias não revelam quem enviou, não duplicam e só a moderação pode revisar", async () => {
  const reporter = await register("denuncia-leitor");
  const second = await register("denuncia-leitor2");
  const target = await register("denuncia-autor");
  const publish = async (session, content) =>
    (await call("/posts", { session, method: "POST", body: { content } })).data.id;
  const reported = await publish(target, "Publicação a revisar");
  const send = (postId, session, body = { category: "spam", details: "Relato para revisar." }) =>
    call(`/posts/${postId}/report`, { session, method: "POST", body });
  const review = (postId, session) =>
    call(`/moderation/reports/${postId}/close`, { session, method: "POST", body: { reason: "Registo da revisão" } });
  assert.equal((await send(reported, null)).status, 401);
  assert.equal((await send(reported, target)).status, 400);
  assert.equal((await send(reported, reporter, { category: "other" })).status, 400);
  assert.equal((await send(reported, reporter)).status, 201);
  assert.equal((await send(reported, reporter)).status, 200);
  assert.equal((await send(reported, second)).status, 201);
  const stored=db.prepare("SELECT details,content_snapshot,sealed FROM post_reports WHERE post_id=?").all(reported);
  assert.equal(stored.length,2);
  assert.ok(stored.every(r=>r.details==="" && r.content_snapshot===null && r.sealed && !r.sealed.includes("Publicação a revisar")));
  assert.equal((await call("/moderation/reports", { session: target })).status, 403);
  assert.equal((await review(reported, reporter)).status, 403);

  const queue = await call("/moderation/reports", { session: staff });
  const item = queue.data.find((row) => row.id === reported);
  assert.equal(queue.headers.get("cache-control"), "private, no-store");
  assert.equal(item.count, 2);
  assert.equal(item.canReview, true);
  assert.ok(item.reports.every((r) => Object.keys(r).sort().join(",") === "category,details,excerpt"));
  assert.ok(!JSON.stringify(item).includes(reporter.user.id));
  assert.equal((await call("/notifications", { session: target })).data.length, 0);
  assert.equal((await call("/me/profile", { session: target, method: "PATCH", body: { publicProfile: false } })).status, 200);
  assert.equal((await call("/moderation/reports", { session: dev })).data.find((row) => row.id === reported).excerpt, null);
  assert.equal((await review(reported, staff)).status, 204);
  assert.ok(!(await call("/moderation/reports", { session: staff })).data.some((row) => row.id === reported));
  assert.equal((await call(`/posts/${reported}`, { session: target })).status, 200);
  assert.ok((await call("/moderation/log", { session: dev })).data.some((row) => row.action === "close-reports" && row.post_id === reported));

  const protectedPost = await publish(dev, "Publicação de conta protegida");
  assert.equal((await send(protectedPost, reporter)).status, 201);
  assert.equal((await call("/moderation/reports", { session: staff })).data.find((row) => row.id === protectedPost).canReview, false);
  assert.equal((await review(protectedPost, staff)).status, 403);
});

test("preferências de mensagens e bloqueios valem para novos envios, sem apagar histórico", async () => {
  const receiver = await register("privacidade-chat");
  const sender = await register("contato-chat");
  const prefs = (session, policy) => call("/me/message-privacy", {
    session, ...(policy ? { method: "PATCH", body: { policy } } : {}),
  });
  const send = (from, to) => call("/messages", { session: from, method: "POST",
    body: { to: to.user.id, text: "Mensagem de teste" } });
  const follow = (from, to) => call(`/users/${to.user.id}/follow`, { session: from, method: "POST" });
  const block = (from, to, method = "PUT") => call(`/messages/blocks/${to.user.id}`, { session: from, method });
  const permission = (from, to) => call(`/messages/permissions/${to.user.id}`, { session: from });
  assert.equal((await prefs(null)).status, 401);
  assert.equal((await prefs(receiver)).data.policy, "everyone");
  assert.equal((await send(sender, receiver)).status, 201);
  assert.equal((await prefs(receiver, "following")).status, 200);
  assert.equal((await send(sender, receiver)).data.code, "MESSAGE_UNAVAILABLE");
  await follow(sender, receiver);
  assert.equal((await send(sender, receiver)).status, 403, "seguir a pessoa não basta");
  await follow(receiver, sender);
  assert.equal((await send(sender, receiver)).status, 201);
  await prefs(receiver, "none");
  assert.equal((await send(sender, receiver)).status, 403);
  assert.equal((await send(receiver, sender)).status, 201, "preferência limita só a entrada");
  await prefs(receiver, "everyone");
  assert.deepEqual((await block(receiver, sender)).data, { canSend: false, blockedByMe: true });
  assert.deepEqual((await permission(sender, receiver)).data, { canSend: false, blockedByMe: false });
  assert.equal((await send(sender, receiver)).status, 403);
  assert.equal((await send(receiver, sender)).status, 403);
  assert.equal((await call(`/messages/${sender.user.id}`, { session: receiver })).data.length, 3);
  assert.ok((await prefs(receiver)).data.blocked.some((person) => person.id === sender.user.id));
  assert.deepEqual((await prefs(sender)).data.blocked, []);
  await block(sender, receiver, "DELETE");
  assert.equal((await send(sender, receiver)).status, 403, "uma conta não remove o bloqueio feito por outra");
  await block(receiver, sender, "DELETE");
  assert.equal((await send(sender, receiver)).status, 201);
});

test("link de arquivo público é temporário, revogável e não reativa após mudança de privacidade", async () => {
  const publisher = await register("dono-do-link");
  const outsider = await register("visitante-link");
  const sharedFile = await upload(publisher, "public", "text/plain", "trabalho.txt");
  const privateFile = await upload(publisher, "private", "text/plain", "rascunho.txt");
  const share = (file, session, method = "GET", body) =>
    call(`/files/${file.data.id}/share`, { session, method, body });
  assert.equal((await share(privateFile, publisher, "POST", { hours: 1 })).status, 409);
  assert.equal((await share(sharedFile, outsider, "POST", { hours: 1 })).status, 404);
  assert.equal((await share(sharedFile, publisher, "POST", { hours: 20 })).status, 400);
  const first = await share(sharedFile, publisher, "POST", { hours: 1 });
  assert.equal(first.status, 201);
  assert.match(first.data.path, /^\/api\/shared-files\/[a-zA-Z0-9_-]{43}$/);
  const status = await share(sharedFile, publisher);
  assert.deepEqual(status.data, { active: true, expiresAt: first.data.expiresAt });
  const download = await fetch(base + first.data.path);
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /^attachment;.*trabalho.txt/);
  assert.equal(download.headers.get("referrer-policy"), "no-referrer");
  assert.match(download.headers.get("cache-control"), /no-store/);
  assert.equal(await download.text(), "file contents");

  assert.equal((await share(sharedFile, publisher, "POST", { hours: 1 })).status, 409);
  const replaced = await share(sharedFile, publisher, "POST", { hours: 24, replace: true });
  assert.equal(replaced.status, 201);
  assert.equal((await fetch(base + first.data.path)).status, 404);
  db.prepare("UPDATE file_share_links SET expires_at=? WHERE file_id=?")
    .run("2000-01-01T00:00:00.000Z", sharedFile.data.id);
  assert.equal((await fetch(base + replaced.data.path)).status, 404);
  const third = await share(sharedFile, publisher, "POST", { hours: 1 });
  const visibility = (value) => call(`/files/${sharedFile.data.id}`, {
    session: publisher, method: "PATCH", body: { visibility: value },
  });
  assert.equal((await visibility("private")).status, 200);
  assert.equal((await visibility("public")).status, 200);
  assert.equal((await fetch(base + third.data.path)).status, 404);
  const fourth = await share(sharedFile, publisher, "POST", { hours: 1 });
  await call("/me/profile", { session: publisher, method: "PATCH", body: { publicProfile: false } });
  assert.equal((await fetch(base + fourth.data.path)).status, 404);
  assert.equal((await share(sharedFile, publisher, "POST", { hours: 1 })).status, 409);
  await call("/me/profile", { session: publisher, method: "PATCH", body: { publicProfile: true } });
  assert.equal((await fetch(base + fourth.data.path)).status, 404);
  const last = await share(sharedFile, publisher, "POST", { hours: 168 });
  assert.equal((await share(sharedFile, outsider, "DELETE")).status, 404);
  assert.equal((await share(sharedFile, publisher, "DELETE")).status, 204);
  assert.equal((await fetch(base + last.data.path)).status, 404);
});

test("autor edita publicação sem perder interações nem substituir uma edição mais recente", async () => {
  const writer = await register("autor-edita");
  const reader = await register("leitor-do-post");
  const original = (await call("/posts", { session: writer, method: "POST", body: { content: "Garatuja inicial" } })).data;
  const postRoute = `/posts/${original.id}`;
  await call(postRoute + "/like", { session: reader, method: "POST" });
  await call(postRoute + "/comments", { session: reader, method: "POST", body: { text: "Bom trabalho" } });
  await call(postRoute + "/report", { session: reader, method: "POST", body: { category: "other", details: "Fila de teste" } });

  const patch = (session, content, editVersion = 0) => call(postRoute, {
    session, method: "PATCH", body: { content, editVersion },
  });
  assert.equal((await patch(reader, "Não é meu")).status, 404);
  assert.equal((await patch(writer, "   ")).status, 400);
  const changed = await patch(writer, "Versão revisada soberana");
  assert.equal(changed.status, 200);
  assert.equal(changed.data.content, "Versão revisada soberana");
  const viewed = (await call(postRoute, { session: reader })).data;
  assert.equal(viewed.id, original.id);
  assert.equal(viewed.createdAt, original.createdAt);
  assert.ok(viewed.editedAt);
  assert.equal(viewed.editVersion, 1);
  assert.equal(viewed.likes, 1);
  assert.equal(viewed.comments, 1);
  assert.equal((await patch(writer, "Rascunho antigo", 0)).data.code, "POST_EDIT_CONFLICT");
  assert.equal((await patch(writer, "Versão revisada soberana", 1)).data.editVersion, 1);
  const newSearch = await call("/search?q=soberana", { session: reader });
  assert.ok(newSearch.data.posts.some((row) => row.id === original.id));
  const oldSearch = await call("/search?q=garatuja", { session: reader });
  assert.ok(!oldSearch.data.posts.some((row) => row.id === original.id));
  const report = (await call("/moderation/reports", { session: staff })).data.find((row) => row.id === original.id);
  assert.equal(report.excerpt, "Versão revisada soberana");
  assert.equal(report.reports[0].excerpt, "Garatuja inicial");
});

test("rascunhos pertencem à conta e só somem ao publicar a versão esperada", async () => {
  const author = await register("rascunho-autor");
  const other = await register("rascunho-visitante");
  const ownerFile = await upload(author, "private");
  const foreign = await upload(other, "public");
  const draft = (session) => call("/me/post-draft", { session });
  const save = (session, content, revision = null, fileId = null) =>
    call("/me/post-draft", { session, method: "PUT", body: { content, revision, fileId } });
  const publish = (session, body) => call("/posts", { session, method: "POST", body });
  assert.equal((await draft(null)).status, 401);
  assert.equal((await save(author, "Arquivo alheio", null, foreign.data.id)).status, 403);
  const original = await save(author, "Privado enquanto é rascunho", null, ownerFile.data.id);
  assert.equal(original.status, 200);
  const first = original.data.draft;
  assert.equal((await draft(author)).headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await draft(author)).data.draft, first);
  assert.equal((await draft(other)).data.draft, null);
  assert.ok(!(await call("/feed", { session: other })).data.some((p) => p.content === first.content));
  assert.equal((await publish(other, { content: "Tentativa alheia", draftRevision: first.revision })).status, 409);
  assert.equal((await save(author, "Já existe um", null)).status, 409);

  const updated = await save(author, "Novo texto guardado", first.revision, ownerFile.data.id);
  assert.notEqual(updated.data.draft.revision, first.revision);
  const latest = updated.data.draft;
  assert.equal((await publish(author, { content: "Rascunho antigo", draftRevision: first.revision })).status, 409);
  assert.equal((await call(`/me/post-draft/${first.revision}`, { session: author, method: "DELETE" })).status, 409);
  assert.equal((await publish(author, { content: "Publicação independente" })).status, 201);
  assert.equal((await draft(author)).data.draft.revision, latest.revision);
  const sent = await publish(author, { content: latest.content, fileId: latest.fileId, draftRevision: latest.revision });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.file.id, ownerFile.data.id);
  assert.equal((await draft(author)).data.draft, null);
  assert.equal((await publish(author, { content: latest.content, draftRevision: latest.revision })).status, 409);
});

test("exportação é um download privado, limitado aos dados da conta autenticada", async () => {
  const account = await register("titular-exportacao");
  const other = await register("outra-exportacao");
  const own = account.user.id;
  const target = other.user.id;
  async function write(path, session, method, body, status = 200) {
    const response = await call(path, { session, method, body });
    assert.equal(response.status, status, JSON.stringify(response.data));
    return response.data;
  }
  const file = await upload(account, "public", "text/plain", "próprio.txt");
  await upload(other, "private", "text/plain", "arquivo alheio.txt");
  const link = await write(`/files/${file.data.id}/share`, account, "POST", { hours: 1 }, 201);
  await write("/me/profile", account, "PATCH", { latitude: -5.8, longitude: -35.2 });
  await write("/me/card", account, "PUT", {
    published: false, title: "Cartão privado", description: "", theme: "grafite",
    links: [{ label: "Meu site", url: "https://example.com" }],
  });
  await write("/me/post-draft", account, "PUT", { content: "Meu rascunho", revision: null, fileId: file.data.id });
  await write("/me/post-draft", other, "PUT", { content: "Rascunho de outra conta", revision: null });
  const post = await write("/posts", account, "POST", { content: "Meu post" }, 201);
  const foreign = await write("/posts", other, "POST", { content: "Texto do post alheio" }, 201);
  await write(`/posts/${foreign.id}/bookmark`, account, "PUT");
  await write(`/posts/${foreign.id}/comments`, account, "POST", { text: "Comentário meu" }, 201);
  await write(`/posts/${post.id}/comments`, other, "POST", { text: "Comentário alheio" }, 201);
  await write(`/posts/${foreign.id}/like`, account, "POST");
  await write(`/users/${target}/follow`, account, "POST");
  await write("/messages", account, "POST", { to: target, text: "Enviada por mim" }, 201);
  await write("/messages", other, "POST", { to: own, text: "Enviada por outra conta" }, 201);
  await write(`/conversations/${target}/pin`, account, "PUT", undefined, 204);
  await write(`/conversations/${target}/mute`, account, "PUT", undefined, 204);
  await write(`/messages/blocks/${target}`, account, "PUT");

  const anonymous = await call("/me/export");
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("cache-control"), "private, no-store");
  const result = await call(`/me/export?userId=${target}`, { session: account });
  assert.equal(result.status, 200);
  assert.match(result.headers.get("content-disposition"), /^attachment; filename=("?)datatree-dados-\d{4}-\d{2}-\d{2}\.json\1$/);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  const data = result.data;
  assert.equal(data.version, 1);
  assert.equal(data.profile.id, own);
  assert.equal(data.profile.email, account.user.email);
  assert.equal(data.profile.latitude, -5.8);
  assert.equal(data.profile.showOnMap, false);
  assert.deepEqual(data.profileCard.links, [{ label: "Meu site", url: "https://example.com/" }]);
  assert.equal(data.profileCard.published, false);
  assert.equal(data.postDraft.content, "Meu rascunho");
  assert.equal(data.postDraft.fileId, file.data.id);
  assert.deepEqual(data.posts.map((p) => p.id), [post.id]);
  assert.deepEqual(data.files.map((f) => f.name), ["próprio.txt"]);
  assert.deepEqual(data.sentMessages.map((m) => m.text), ["Enviada por mim"]);
  assert.deepEqual(data.comments.map((c) => c.text), ["Comentário meu"]);
  assert.deepEqual(data.likes.map((l) => l.postId), [foreign.id]);
  assert.deepEqual(data.bookmarks.map((b) => b.postId), [foreign.id]);
  assert.deepEqual(data.following.map((f) => f.accountId), [target]);
  assert.deepEqual(data.blockedAccounts.map((b) => b.accountId), [target]);
  assert.deepEqual(data.pinnedConversations, [{ accountId: target }]);
  assert.deepEqual(data.mutedConversations, [{ accountId: target }]);

  const serialized = JSON.stringify(data);
  for (const privateValue of [
    "password_hash", "stored_name", "revision", "file contents", "token_hash",
    account.token, link.path.split("/").at(-1), other.user.email,
    "Texto do post alheio", "Rascunho de outra conta", "Comentário alheio",
    "arquivo alheio.txt", "Enviada por outra conta",
  ]) assert.ok(!serialized.includes(privateValue), `não exporta: ${privateValue}`);
  const reverse = await call("/me/export", { session: other });
  assert.equal(reverse.data.profile.id, target);
  assert.deepEqual(reverse.data.sentMessages.map((m) => m.text), ["Enviada por outra conta"]);
  assert.deepEqual(reverse.data.bookmarks, []);
  assert.deepEqual(reverse.data.blockedAccounts, []);
  assert.deepEqual(reverse.data.pinnedConversations, []);
  assert.deepEqual(reverse.data.mutedConversations, []);
  await write(`/conversations/${target}/pin`, account, "DELETE", undefined, 204);
  await write(`/conversations/${target}/mute`, account, "DELETE", undefined, 204);
  const after = await call("/me/export", { session: account });
  assert.deepEqual(after.data.pinnedConversations, []);
  assert.deepEqual(after.data.mutedConversations, []);
});

test("avisos de cada tipo respeitam a preferência, preservam o histórico e não afetam os recursos", async () => {
  const person = await register("avisos-conta");
  const visitor = await register("avisos-outra-conta");
  const path = "/me/notification-preferences";
  const defaults = { like: true, comment: true, repost: true, follow: true, message: true };
  const get = (session) => call(path, { session });
  const set = (body, route = path) => call(route, { session: person, method: "PATCH", body });
  const notices = async () => (await call("/notifications", { session: person })).data;
  const act = (route, body) => call(route, { session: visitor, method: "POST", body });
  assert.equal((await get()).status, 401);
  assert.equal((await get(person)).headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await get(person)).data, defaults);
  const post = (await call("/posts", { session: person, method: "POST", body: { content: "Recebe reações" } })).data;
  const old = await act(`/posts/${post.id}/comments`, { text: "Antes de silenciar" });
  assert.equal(old.status, 201);

  for (const body of [{}, { like: false, follow: "false" }, { userId: visitor.user.id }, { other: false }]) {
    assert.equal((await set(body)).status, 400);
    assert.deepEqual((await get(person)).data, defaults);
  }
  const muted = { like: false, comment: false, repost: false, follow: false, message: false };
  const patch = await set(muted, path + "?userId=" + visitor.user.id);
  assert.equal(patch.status, 200);
  assert.deepEqual(patch.data, muted);
  assert.deepEqual((await get(visitor)).data, defaults);
  assert.equal((await act(`/posts/${post.id}/like`)).data.liked, true);
  assert.equal((await act(`/posts/${post.id}/repost`)).data.reposted, true);
  assert.equal((await act(`/users/${person.user.id}/follow`)).data.following, true);
  assert.equal((await act(`/posts/${post.id}/comments`, { text: "Depois de silenciar" })).status, 201);
  assert.equal((await act("/messages", { to: person.user.id, text: "Aparece no chat" })).status, 201);
  const conversation = await call(`/messages/${visitor.user.id}`, { session: person });
  assert.ok(conversation.data.some((message) => message.text === "Aparece no chat"));
  assert.deepEqual((await notices()).map((item) => item.type), ["comment"]);

  assert.deepEqual((await set({ message: true })).data, { ...muted, message: true });
  assert.equal((await act("/messages", { to: person.user.id, text: "Voltou a avisar" })).status, 201);
  assert.deepEqual((await notices()).map((item) => item.type).sort(), ["comment", "message"]);
  const exported = await call("/me/export", { session: person });
  assert.deepEqual(exported.data.notificationPreferences, { ...muted, message: true });
});

test("a central indica destinos internos e só o titular pode marcar um aviso específico", async () => {
  const person = await register("titular-central");
  const actor = await register("autor-dos-avisos");
  const own = (await call("/posts", { session: person, method: "POST", body: { content: "Post da central" } })).data;
  const act = (route, body) => call(route, { session: actor, method: "POST", body });
  const comment = await act(`/posts/${own.id}/comments`, { text: "Comentário da central" });
  assert.equal(comment.status, 201);
  assert.equal((await act(`/posts/${own.id}/like`)).status, 200);
  assert.equal((await act(`/users/${person.user.id}/follow`)).status, 200);
  assert.equal((await act("/messages", { to: person.user.id, text: "Mensagem da central" })).status, 201);
  const rows = async () => (await call("/notifications", { session: person })).data;
  const byType = Object.fromEntries((await rows()).map((row) => [row.type, row]));
  assert.deepEqual(byType.comment.target, { kind: "post", id: own.id, comments: true, commentId: comment.data.id });
  assert.deepEqual(byType.like.target, { kind: "post", id: own.id, comments: false });
  assert.deepEqual(byType.message.target, { kind: "chat", person: {
    id: actor.user.id, username: actor.user.username, name: actor.user.name,
  }});
  assert.equal(byType.follow.target.kind, "profile");
  db.prepare("UPDATE notifications SET link=? WHERE id=?").run(`post:${own.id}`, byType.comment.id);
  assert.deepEqual((await rows()).find((row) => row.type === "comment").target, { kind: "post", id: own.id, comments: true });
  const route = `/notifications/${byType.comment.id}/read`;
  assert.equal((await call(route, { method: "PUT" })).status, 401);
  assert.equal((await call(route, { session: actor, method: "PUT" })).status, 404);
  assert.equal((await rows()).some((row) => row.read), false);
  const change = await call(route, { session: person, method: "PUT" });
  assert.deepEqual(change.data, { read: true });
  assert.equal(change.headers.get("cache-control"), "private, no-store");
  const getRead = db.prepare("SELECT read_at FROM notifications WHERE id=?");
  const originalReadTime = getRead.get(byType.comment.id).read_at;
  assert.equal((await call(route, { session: person, method: "PUT" })).status, 200);
  assert.equal(getRead.get(byType.comment.id).read_at, originalReadTime);
  assert.deepEqual((await rows()).filter((row) => row.read).map((row) => row.type), ["comment"]);
  await call(`/posts/${own.id}`, { session: person, method: "DELETE" });
  assert.equal((await call(`/posts/${own.id}`, { session: person })).status, 404);
  const obsolete = (await rows()).find((row) => row.type === "comment");
  assert.ok(obsolete.target);
  assert.ok(!JSON.stringify(obsolete).includes("Comentário da central"));
  db.prepare("UPDATE notifications SET link=? WHERE id=?").run("https://example.org/", byType.like.id);
  assert.equal((await rows()).find((row) => row.type === "like").target, null);
});

test("um destaque por perfil, sem reordenar o feed ou alterar a privacidade", async () => {
  const author = await register("autor-fixa-post");
  const other = await register("visitante-do-destaque");
  const privateFile = (await upload(author, "private", "text/plain", "não revelar.txt")).data;
  async function publish(content, fileId) {
    const response = await call("/posts", { session: author, method: "POST", body: { content, fileId } });
    assert.equal(response.status, 201);
    return response.data;
  }
  const older = await publish("Vai para o topo do perfil", privateFile.id);
  const later = await publish("Post recente", null);
  db.prepare("UPDATE posts SET created_at=? WHERE id=?").run("2001-01-01T00:00:00.000Z", older.id);
  const profile = (session) => call(`/users/${author.user.username}/posts`, { session });
  const change = (post, session, method = "PUT") => call(`/posts/${post.id}/pin`, { session, method });
  const ids = (rows) => rows.map((row) => [row.id, row.pinned]);

  assert.equal((await change(older)).status, 401);
  assert.equal((await change(older, other)).status, 404);
  assert.deepEqual(ids((await profile(other)).data), [[later.id, false], [older.id, false]]);
  const pinned = await change(older, author);
  assert.equal(pinned.status, 200);
  assert.deepEqual(pinned.data, { pinnedPostId: older.id });
  const listed = (await profile(other)).data;
  assert.deepEqual(ids(listed), [[older.id, true], [later.id, false]]);
  assert.equal(listed[0].file, null);
  assert.equal(listed[0].fileUnavailable, true);
  assert.ok(!JSON.stringify(listed).includes("não revelar.txt"));
  const feed = (await call("/feed", { session: other })).data;
  assert.ok(feed.some((post) => post.id === later.id));
  assert.ok(!feed.some((post) => post.pinned), "destaque só aparece no perfil");
  assert.equal((await call("/me/export", { session: author })).data.pinnedPostId, older.id);

  assert.equal((await change(later, author)).data.pinnedPostId, later.id);
  assert.equal((await change(older, author, "DELETE")).data.pinnedPostId, later.id, "uma aba velha não limpa outro destaque");
  assert.equal((await change(later, other, "DELETE")).data.pinnedPostId, null);
  assert.deepEqual(ids((await profile(author)).data), [[later.id, true], [older.id, false]]);
  assert.equal((await change(later, author, "DELETE")).data.pinnedPostId, null);
  assert.deepEqual(ids((await profile(author)).data), [[later.id, false], [older.id, false]]);

  await change(older, author);
  await call("/me/profile", { session: author, method: "PATCH", body: { publicProfile: false } });
  assert.equal((await profile(other)).status, 404);
  assert.deepEqual(ids((await profile(author)).data), [[older.id, true], [later.id, false]]);
  assert.equal((await call(`/moderation/posts/${older.id}/remove`, {
    session: staff, method: "POST", body: { reason: "Removido em teste" },
  })).status, 204);
  assert.equal((await change(older, author)).status, 404);
  assert.equal((await call("/me/export", { session: author })).data.pinnedPostId, null);
  assert.deepEqual(ids((await profile(author)).data), [[later.id, false]]);
  await change(later, author);
  assert.equal((await call(`/posts/${later.id}`, { session: author, method: "DELETE" })).status, 204);
  assert.equal((await call("/me/export", { session: author })).data.pinnedPostId, null);
});

test("histórico da conversa é paginado sem lacunas mesmo com horários iguais e novas mensagens", async () => {
  const recipient = await register("leitor-do-historico");
  const sender = await register("autor-do-historico");
  const outsider = await register("fora-do-historico");
  const p = recipient.user.id, q = sender.user.id, x = outsider.user.id;
  const insert = db.prepare("INSERT INTO messages(id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)");
  const put = (i, from = i % 2 ? p : q, to = from === p ? q : p) => {
    const key = `hist-${String(i).padStart(3, "0")}`;
    insert.run(key, from, to, `Mensagem ${i}`, "2026-12-11T16:00:00.000Z");
    return key;
  };
  const range = (from, through) => Array.from({ length: through - from + 1 }, (_, index) => from + index);
  const expected = (from, through) => range(from, through).map((i) => `Mensagem ${i}`);
  const history = (query = "", session = recipient) => call(`/messages/${q}${query}`, { session });
  for (const i of range(1, 95)) put(i);
  const outsideCursor = put(999, q, x);
  const recent = await history();
  assert.equal(recent.status, 200);
  assert.equal(recent.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(recent.data.map((m) => m.text), expected(56, 95));
  assert.ok(recent.data.every((m) => m.position === undefined));
  assert.equal(recent.headers.get("x-next-cursor"), "hist-056");
  assert.equal(recent.headers.get("x-latest-cursor"), "hist-095");

  for (const i of range(96, 140)) put(i);
  const prev = await history("?before=hist-056");
  assert.deepEqual(prev.data.map((m) => m.text), expected(16, 55));
  assert.equal(prev.headers.get("x-next-cursor"), "hist-016");
  const first = await history("?before=hist-016");
  assert.deepEqual(first.data.map((m) => m.text), expected(1, 15));
  assert.equal(first.headers.get("x-next-cursor"), null);
  const ahead = await history("?after=hist-095");
  assert.deepEqual(ahead.data.map((m) => m.text), expected(96, 135));
  assert.equal(ahead.headers.get("x-latest-cursor"), "hist-135");
  assert.ok(ahead.headers.get("x-next-cursor"));
  const last = await history("?after=hist-135");
  assert.deepEqual(last.data.map((m) => m.text), expected(136, 140));
  assert.equal(last.headers.get("x-next-cursor"), null);
  assert.deepEqual((await history("?after=hist-140")).data, []);

  assert.equal((await history(`?before=${outsideCursor}`)).status, 400);
  assert.equal((await history("?after=hist-095", outsider)).status, 400);
  assert.equal((await history("?before=hist-056&after=hist-095")).status, 400);
  assert.equal((await history("?before=hist-056&before=hist-016")).status, 400);
  assert.deepEqual((await history("", outsider)).data.map((m) => m.text), ["Mensagem 999"]);
});

test("resposta cita só mensagens da mesma conversa e preserva a citação fora da página original", async () => {
  const alice = await register("alice-cita");
  const bob = await register("bob-cita");
  const eve = await register("eve-sem-citacao");
  const send = (from, to, text, replyToId) =>
    call("/messages", { session: from, method: "POST", body: { to: to.user.id, text, replyToId } });
  const original = (await send(alice, bob, `Áudio?\n  Não. ${"🌳".repeat(165)}`)).data;
  const different = (await send(alice, eve, "Segredo de outra conversa")).data;
  const invalid = await send(bob, alice, "não pode citar", different.id);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, "MESSAGE_REPLY_INVALID");
  assert.deepEqual((await send(bob, alice, "não existe", "nunca-enviada")).data, invalid.data);
  assert.equal((await send(bob, alice, "malformada", { id: original.id })).status, 400);
  const blocked = await call(`/messages/blocks/${bob.user.id}`, { session: alice, method: "PUT" });
  assert.equal(blocked.status, 200);
  assert.equal((await send(bob, alice, "não passa pelo bloqueio", original.id)).status, 403);
  await call(`/messages/blocks/${bob.user.id}`, { session: alice, method: "DELETE" });

  const insert = db.prepare("INSERT INTO messages(id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)");
  for (let i = 0; i < 41; i++)
    insert.run(`citacao-recheio-${i}`, alice.user.id, bob.user.id, `Lembrete ${i}`, new Date().toISOString());
  const response = await send(bob, alice, "Agora deu pra entender.", original.id);
  assert.equal(response.status, 201);
  const quote = response.data.replyTo;
  assert.equal(quote.id, original.id);
  assert.equal(quote.senderId, alice.user.id);
  assert.ok(quote.excerpt.startsWith("Áudio? Não. "));
  assert.equal(Array.from(quote.excerpt).length, 161);
  assert.ok(quote.excerpt.endsWith("…"));

  const page = (await call(`/messages/${bob.user.id}`, { session: alice })).data;
  assert.equal(page.length, 40);
  assert.ok(!page.some((row) => row.id === original.id));
  assert.deepEqual(page.at(-1).replyTo, quote);
  const outsider = (await call(`/messages/${bob.user.id}`, { session: eve })).data;
  assert.deepEqual(outsider, []);
  const exportData = (await call("/me/export", { session: bob })).data;
  assert.equal(exportData.sentMessages.find((row) => row.id === response.data.id).replyToId, original.id);
  assert.ok(!JSON.stringify(exportData).includes("Áudio?"));
});

test("busca no chat encontra trechos antigos sem acentos, limita ao par e não marca como lido", async () => {
  const reader = await register("busca-chat-leitor");
  const author = await register("busca-chat-autor");
  const stranger = await register("busca-chat-fora");
  const insert = db.prepare("INSERT INTO messages(id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)");
  const a = author.user.id, b = reader.user.id, c = stranger.user.id;
  const at = "2026-12-11T16:00:00.000Z";
  insert.run("busca-chat-exata", a, b, "x".repeat(120) + " Revisão do trabalho " + "z".repeat(120), at);
  for (let i = 1; i <= 52; i++) {
    insert.run(`busca-chat-${i}`, i % 2 ? a : b, i % 2 ? b : a, i <= 23 ? `Café ${i}` : `Outro assunto ${i}`, at);
  }
  insert.run("busca-chat-de-fora", a, c, "Revisão de outra pessoa", at);
  insert.run("busca-chat-percent", a, b, "100% pronto", at);
  const search = (query, before, session = reader) => call(`/messages/${a}/search`, {
    session, method: "POST", body: { query, before },
  });
  const found = await search("REVISAO");
  assert.equal(found.status, 200);
  assert.equal(found.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(found.data.matches.map((row) => row.id), ["busca-chat-exata"]);
  assert.equal(found.data.matches[0].snippet.match, "Revisão");
  assert.equal(found.data.matches[0].snippet.clipped, true);
  assert.match(found.data.matches[0].snippet.before, /^…/);
  assert.deepEqual((await search("0%")).data.matches.map((row) => row.id), ["busca-chat-percent"]);
  assert.equal((await search("x")).status, 400);
  assert.equal((await search("a".repeat(97))).status, 400);
  assert.equal((await search("revisao", "busca-chat-de-fora")).status, 400);
  assert.deepEqual((await search("revisao", undefined, stranger)).data.matches.map((row) => row.id), ["busca-chat-de-fora"]);
  assert.equal((await call(`/messages/${a}/search`, { method: "POST", body: { query: "revisao" } })).status, 401);

  const coffee = (await search("cafe")).data;
  assert.equal(coffee.matches.length, 20);
  assert.equal(coffee.nextCursor, "busca-chat-4");
  const rest = (await search("cafe", coffee.nextCursor)).data;
  assert.deepEqual(rest.matches.map((row) => row.id), ["busca-chat-3", "busca-chat-2", "busca-chat-1"]);
  assert.equal(rest.nextCursor, null);
  assert.equal(db.prepare("SELECT read_at FROM messages WHERE id='busca-chat-exata'").get().read_at, null);
  await call(`/messages/blocks/${a}`, { session: reader, method: "PUT" });
  assert.equal((await search("revisao")).data.matches.length, 1, "o bloqueio não apaga o histórico da dupla");
});

test("anexo do chat só abre para a dupla, preserva o arquivo original e pode ser revogado", async () => {
  const owner = await register("chat-arquivo-dono");
  const recipient = await register("chat-arquivo-destino");
  const stranger = await register("chat-arquivo-visitante");
  const file = (await upload(owner, "private", "text/plain", "anexo privado.txt")).data;
  const elsewhere = (await upload(stranger, "public", "text/plain", "arquivo alheio.txt")).data;
  const send = (session, to, attachmentFileId, text) =>
    call("/messages", { session, method: "POST", body: { to: to.user.id, attachmentFileId, text } });
  const denied = await send(owner, recipient, elsewhere.id);
  assert.equal(denied.status, 404);
  assert.equal((await send(owner, recipient, undefined, "  ")).status, 400);
  assert.equal((await call(`/messages/${owner.user.id}`, { session: recipient })).data.length, 0);
  const first = await send(owner, recipient, file.id);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.text, "");
  assert.equal(first.data.attachment.name, "anexo privado.txt");
  const path = first.data.attachment.downloadUrl;
  const download = (session, url = path) => fetch(base + url, {
    headers: session ? { Authorization: `Bearer ${session.token}` } : {},
  });
  const allowed = await download(recipient);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("cache-control"), "private, no-store");
  assert.match(allowed.headers.get("content-disposition"), /attachment;.*anexo privado\.txt/);
  assert.equal(await allowed.text(), "file contents");
  assert.equal((await download()).status, 401);
  assert.equal((await download(stranger)).status, 404);
  assert.equal((await download(recipient, file.downloadUrl)).status, 403);
  assert.equal((await call("/files", { session: recipient })).data.length, 0);
  const history = await call(`/messages/${owner.user.id}`, { session: recipient });
  assert.deepEqual(history.data[0].attachment, first.data.attachment);
  const quote = await call("/messages", { session: recipient, method: "POST", body: {
    to: owner.user.id, text: "Recebi", replyToId: first.data.id,
  }});
  assert.equal(quote.data.replyTo.excerpt, "Anexo");
  const second = await send(owner, recipient, file.id, "Enviei o mesmo arquivo em outra mensagem");
  assert.equal(second.status, 201);
  const revoke = (session) => call(`/messages/attachments/${first.data.id}`, { session, method: "DELETE" });
  assert.equal((await revoke(recipient)).status, 404);
  assert.equal((await revoke(owner)).status, 204);
  assert.equal((await revoke(owner)).status, 204);
  assert.equal((await download(recipient)).status, 404);
  assert.equal((await download(recipient, second.data.attachment.downloadUrl)).status, 200);
  assert.equal((await download(owner, file.downloadUrl)).status, 200);
  const rows = (await call(`/messages/${owner.user.id}`, { session: recipient })).data;
  assert.deepEqual(rows.find((row) => row.id === first.data.id).attachment, { unavailable: true });
  assert.equal((await call(`/files/${file.id}`, { session: owner, method: "DELETE" })).status, 204);
  assert.equal((await download(recipient, second.data.attachment.downloadUrl)).status, 404);
  await call(`/messages/blocks/${owner.user.id}`, { session: recipient, method: "PUT" });
  assert.equal((await send(owner, recipient, file.id, "bloqueado")).status, 403);
});

test("prévia de foto no chat é privada, sem cache e revogável por mensagem", async () => {
  const send = (fileId) => call("/messages", { session: owner, method: "POST",
    body: { to: viewer.user.id, attachmentFileId: fileId, text: "" } });
  const photo = (await upload(owner, "private", "image/png", "foto do chat.png")).data;
  const first = await send(photo.id);
  assert.equal(first.status, 201);
  const url = first.data.attachment.previewUrl;
  assert.equal(url, `/api/messages/attachments/${first.data.id}/preview`);
  const get = (session, target = url, headers = {}) => fetch(base + target, {
    headers: { ...headers, ...(session ? { Authorization: `Bearer ${session.token}` } : {}) },
  });
  const preview = await get(viewer);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.equal(preview.headers.get("x-content-type-options"), "nosniff");
  assert.match(preview.headers.get("content-security-policy"), /sandbox/);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), mediaBytes["image/png"]);
  assert.equal((await get(owner)).status, 200);
  assert.equal((await get()).status, 401);
  assert.equal((await get(stranger)).status, 404);
  assert.equal((await get(viewer, photo.previewUrl)).status, 403);
  const second = await send(photo.id);
  await call(`/messages/attachments/${first.data.id}`, { session: owner, method: "DELETE" });
  assert.equal((await get(viewer, url, { "If-None-Match": preview.headers.get("etag") })).status, 404);
  assert.equal((await get(viewer, second.data.attachment.previewUrl)).status, 200);
  const svg = (await upload(owner, "private", "image/svg+xml", "ilustracao.svg")).data;
  const unsupported = await send(svg.id);
  assert.equal(unsupported.status, 201);
  assert.equal(unsupported.data.attachment.previewUrl, undefined);
  assert.equal((await get(viewer, `/api/messages/attachments/${unsupported.data.id}/preview`)).status, 415);
  assert.equal((await get(viewer, unsupported.data.attachment.downloadUrl)).status, 200);
});

test("abrir mensagem original confere a dupla sem mudar o estado de leitura", async () => {
  const sender = await register("original-remetente");
  const reader = await register("original-leitor");
  const file = (await upload(sender, "private", "text/plain", "Notas da aula.txt")).data;
  const text = "Trecho antigo\n" + "Agora o restante. ".repeat(20);
  const sent = await call("/messages", { session: sender, method: "POST",
    body: { to: reader.user.id, text, attachmentFileId: file.id } });
  assert.equal(sent.status, 201);
  const id = sent.data.id;
  const original = (session, contact) => call(`/messages/${contact.user.id}/original/${id}`, { session });
  assert.equal((await original(null, sender)).status, 401);
  assert.equal((await original(stranger, sender)).status, 404);
  assert.equal((await original(reader, stranger)).status, 404);
  const result = await original(reader, sender);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.data, { id, sender_id: sender.user.id, text: text.trim(),
    created_at: sent.data.created_at, attachment: { name: "Notas da aula.txt" } });
  assert.equal((await original(sender, reader)).status, 200);
  assert.equal(db.prepare("SELECT read_at FROM messages WHERE id=?").get(id).read_at, null);
  await call(`/messages/attachments/${id}`, { session: sender, method: "DELETE" });
  assert.deepEqual((await original(reader, sender)).data.attachment, { unavailable: true });
});

test("a prévia de áudio no chat é limitada à dupla e à mensagem que deu acesso", async () => {
  const sender = await register("audio-chat-remetente");
  const receiver = await register("audio-chat-destino");
  const file = (await upload(sender, "private", "audio/wav", "Aula falada.wav")).data;
  const send = () => call("/messages", { session: sender, method: "POST",
    body: { to: receiver.user.id, attachmentFileId: file.id } });
  const first = await send();
  assert.equal(first.status, 201);
  const message = first.data;
  const { previewKind, previewUrl } = message.attachment;
  assert.equal(previewKind, "audio");
  assert.equal(previewUrl, `/api/messages/attachments/${message.id}/preview`);
  const get = (session, url = previewUrl) => call(url.slice(4), { session });
  assert.equal((await get()).status, 401);
  assert.equal((await get(stranger)).status, 404);
  assert.equal((await get(receiver, file.previewUrl)).status, 403);
  const preview = await get(receiver);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.equal(preview.headers.get("content-type"), "audio/wav");
  assert.equal(preview.data, mediaBytes["audio/wav"].toString());
  const gallery = () => call(`/messages/${sender.user.id}/attachments/list`, { session: receiver,
    method: "POST", body: { kind: "audio", query: "aula", direction: "received" } });
  const photos = await call(`/messages/${sender.user.id}/attachments/list`, { session: receiver,
    method: "POST", body: { kind: "images" } });
  assert.deepEqual(photos.data.files, []);
  assert.deepEqual((await gallery()).data.files.map((row) => [row.messageId, row.previewKind, row.previewUrl]),
    [[message.id, "audio", previewUrl]]);
  const another = (await send()).data;
  await call(`/messages/attachments/${message.id}`, { session: sender, method: "DELETE" });
  assert.equal((await get(receiver)).status, 404);
  assert.equal((await get(receiver, another.attachment.previewUrl)).status, 200);
  assert.deepEqual((await gallery()).data.files.map((row) => row.messageId), [another.id]);
  db.prepare("UPDATE files SET size_bytes=? WHERE id=?").run(10 * 1024 * 1024 + 1, file.id);
  assert.equal((await get(receiver, another.attachment.previewUrl)).status, 415);
  assert.equal((await gallery()).data.files[0].previewUrl, undefined);
  assert.equal((await get(receiver, another.attachment.downloadUrl)).status, 200);
});

test("envio direto do chat grava arquivo privado e mensagem uma vez, ou descarta o arquivo inteiro", async () => {
  const sender = await register("direto-chat-remetente");
  const receiver = await register("direto-chat-destino");
  const other = await register("direto-chat-outro");
  const directory = path.join(temporary, "uploads");
  const filesOnDisk = () => fs.readdirSync(directory).length;
  const originalCount = filesOnDisk();
  const key = "ab".repeat(16);
  async function direct(to, caption, uploadKey = key, mime = "text/plain") {
    const form = new FormData();
    form.set("to", to);
    form.set("text", caption);
    form.set("file", new Blob(["arquivo direto do aparelho"], { type: mime }), "Aula prática.txt");
    const response = await fetch(base + "/api/messages/upload", {
      method: "POST", headers: { Authorization: `Bearer ${sender.token}`, "X-Upload-Key": uploadKey }, body: form,
    });
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await direct(receiver.user.id, "", "invalido")).status, 400);
  assert.equal((await direct("conta-inexistente", "")).status, 400);
  assert.equal(filesOnDisk(), originalCount);
  await call(`/messages/blocks/${sender.user.id}`, { session: receiver, method: "PUT" });
  assert.equal((await direct(receiver.user.id, "Bloqueada")).status, 403);
  assert.equal(filesOnDisk(), originalCount);
  assert.deepEqual((await call("/files", { session: sender })).data, []);
  await call(`/messages/blocks/${sender.user.id}`, { session: receiver, method: "DELETE" });

  const accepted = await direct(receiver.user.id, "Segue a aula");
  assert.equal(accepted.status, 201);
  assert.equal(accepted.data.attachment.name, "Aula prática.txt");
  assert.equal(filesOnDisk(), originalCount + 1);
  const replay = await direct(receiver.user.id, "Segue a aula");
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, accepted.data);
  assert.equal((await direct(other.user.id, "Segue a aula")).status, 409);
  assert.equal(filesOnDisk(), originalCount + 1);
  const myFiles = (await call("/files", { session: sender })).data;
  assert.equal(myFiles.length, 1);
  assert.equal(myFiles[0].visibility, "private");
  assert.equal((await call(`/files/${myFiles[0].id}/download`, { session: receiver })).status, 403);
  const received = (await call(`/messages/${sender.user.id}`, { session: receiver })).data;
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].attachment, accepted.data.attachment);
  const notices = (await call("/notifications", { session: receiver })).data;
  assert.equal(notices.filter((row) => row.type === "message").length, 1);
  const attachment = await fetch(base + received[0].attachment.downloadUrl, { headers: { Authorization: `Bearer ${receiver.token}` } });
  assert.equal(await attachment.text(), "arquivo direto do aparelho");
});

test("a lista de anexos é limitada à conversa e filtra inclusive arquivos de páginas antigas", async () => {
  const sender = await register("lista-arquivos-envia");
  const receiver = await register("lista-arquivos-recebe");
  const other = await register("lista-arquivos-outra");
  const senderFile = (await upload(sender, "private", "text/plain", "Relatório antigo.txt")).data;
  const receiverFile = (await upload(receiver, "private", "text/plain", "Recibo recente.txt")).data;
  await upload(sender, "private", "text/plain", "Relatório nunca enviado.txt");
  const send = (from, to, file) => call("/messages", {
    session: from, method: "POST", body: { to: to.user.id, attachmentFileId: file.id },
  });
  const first = (await send(sender, receiver, senderFile)).data;
  const newest = (await send(receiver, sender, receiverFile)).data;
  const foreign = (await send(sender, other, senderFile)).data;
  const insert = db.prepare("INSERT INTO messages(id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)");
  for (let i = 0; i < 41; i++)
    insert.run(`lista-sem-anexo-${i}`, receiver.user.id, sender.user.id, "Sem anexo", new Date().toISOString());
  const list = (body = {}, session = receiver, contact = sender) => call(`/messages/${contact.user.id}/attachments/list`, {
    session, method: "POST", body,
  });
  const both = await list();
  assert.equal(both.status, 200);
  assert.equal(both.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(both.data.files.map(({ messageId, sent }) => [messageId, sent]), [[newest.id, true], [first.id, false]]);
  assert.ok(both.data.files.every((row) => !row.fileId && !row.stored_name));
  assert.deepEqual((await list({ query: "RELATORIO", direction: "received" })).data.files.map((row) => row.messageId), [first.id]);
  assert.deepEqual((await list({ direction: "sent" })).data.files.map((row) => row.messageId), [newest.id]);
  assert.deepEqual((await list({ direction: "sent", query: "relatorio" })).data.files, []);
  assert.equal((await list({ before: foreign.id })).status, 400);
  assert.equal((await list({ direction: "fora" })).status, 400);
  assert.equal((await call(`/messages/${sender.user.id}/attachments/list`, { method: "POST", body: {} })).status, 401);
  assert.deepEqual((await list({}, other)).data.files.map((row) => row.messageId), [foreign.id]);
  assert.equal(db.prepare("SELECT read_at FROM messages WHERE id=?").get(first.id).read_at, null);
  for (let i = 0; i < 20; i++) {
    insert.run(`catalogo-pagina-${i}`, sender.user.id, receiver.user.id, "", new Date().toISOString());
    db.prepare("INSERT INTO message_attachments(message_id,file_id) VALUES (?,?)").run(`catalogo-pagina-${i}`, senderFile.id);
  }
  const initial = (await list()).data;
  assert.equal(initial.files.length, 20);
  assert.equal(initial.nextCursor, "catalogo-pagina-0");
  const last = (await list({ before: initial.nextCursor })).data;
  assert.deepEqual(last.files.map((row) => row.messageId), [newest.id, first.id]);
  assert.equal(last.nextCursor, null);
  await call(`/messages/attachments/${first.id}`, { session: sender, method: "DELETE" });
  assert.deepEqual((await list({ before: initial.nextCursor })).data.files.map((row) => row.messageId), [newest.id]);
});

test("a galeria encontra imagens antes de paginar e só oferece a prévia privada da conversa", async () => {
  const sender = await register("galeria-remetente");
  const receiver = await register("galeria-destino");
  const list = (body, session = receiver) => call(`/messages/${sender.user.id}/attachments/list`, {
    session, method: "POST", body,
  });
  const share = async (from, to, type, name) => {
    const file = (await upload(from, "private", type, name)).data;
    const result = await call("/messages", { session: from, method: "POST",
      body: { to: to.user.id, attachmentFileId: file.id } });
    assert.equal(result.status, 201);
    return result.data;
  };
  const photo = await share(sender, receiver, "image/jpeg", "Férias na praia.jpg");
  const sent = await share(receiver, sender, "image/svg+xml", "Férias.svg");
  const forgedName = await share(sender, receiver, "text/plain", "Férias não é foto.jpg");
  for (let i = 0; i < 20; i++) {
    const id = `galeria-documento-${i}`;
    db.prepare("INSERT INTO messages (id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)")
      .run(id, sender.user.id, receiver.user.id, "", new Date().toISOString());
    db.prepare("INSERT INTO message_attachments (message_id,file_id) SELECT ?,file_id FROM message_attachments WHERE message_id=?")
      .run(id, forgedName.id);
  }
  assert.equal((await list({})).data.files.some((row) => row.messageId === photo.id), false);
  const result = await list({ kind: "images", query: "ferias", direction: "received" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.files.map((row) => [row.messageId, row.previewUrl]), [[photo.id, photo.attachment.previewUrl]]);
  assert.equal(result.data.nextCursor, null);
  const mine = (await list({ kind: "images", direction: "sent" })).data.files;
  assert.deepEqual(mine.map((row) => [row.messageId, row.previewUrl]), [[sent.id, undefined]]);
  assert.deepEqual((await list({ kind: "images" }, stranger)).data.files, []);
  assert.equal((await list({ kind: "unknown" })).status, 400);
  await call(`/messages/attachments/${photo.id}`, { session: sender, method: "DELETE" });
  assert.deepEqual((await list({ kind: "images", direction: "received" })).data.files, []);
});

test("o endereço de um perfil não libera email, arquivos privados ou acesso após ocultar o perfil", async () => {
  const profileOwner = await register("compartilha-perfil");
  const visitor = await register("visita-perfil");
  await upload(profileOwner, "private", "text/plain", "privado-perfil.txt");
  const route = `/users/${profileOwner.user.username}`;
  assert.equal((await call(route)).status, 401);
  const before = await call(route, { session: visitor });
  assert.equal(before.status, 200);
  assert.equal(before.headers.get("cache-control"), "private, no-store");
  assert.equal(before.data.email, undefined);
  assert.equal(before.data.latitude, null);
  assert.deepEqual((await call(route + "/files", { session: visitor })).data, []);
  await call("/me/profile", { session: profileOwner, method: "PATCH", body: { publicProfile: false } });
  for (const path of [route, route + "/files", route + "/posts"]) {
    const after = await call(path, { session: visitor });
    assert.equal(after.status, 404);
    assert.equal(after.headers.get("cache-control"), "private, no-store");
  }
  assert.equal((await call(route, { session: profileOwner })).status, 200);
});

test("coleções de salvos ficam na conta e excluí-las mantém as publicações salvas", async () => {
  const member = await register("salvos-de-colecao");
  const other = await register("fora-da-colecao");
  const path = "/bookmark-collections";
  const make = (session, name) => call(path, { session, method: "POST", body: { name } });
  const book = (post, session, method = "PUT") => call(`/posts/${post.id}/bookmark`, { session, method });
  const assign = (post, session, collectionId) => call(`/bookmarks/${post.id}/collection`, {
    session, method: "PUT", body: { collectionId },
  });
  const list = (session, filter) => call("/bookmarks" + (filter ? "?collection=" + filter : ""), { session });
  const post = (await call("/posts", { session: other, method: "POST", body: { content: "Item para coleção" } })).data;
  const spare = (await call("/posts", { session: other, method: "POST", body: { content: "Outro para coleção" } })).data;
  assert.equal((await call(path)).status, 401);
  const report = await make(member, "  Relatórios de aula  ");
  assert.equal(report.status, 201);
  assert.equal(report.data.name, "Relatórios de aula");
  assert.equal((await make(member, "relatorios   DE AULA")).status, 409);
  const foreign = await make(other, "Relatórios de aula");
  assert.equal(foreign.status, 201);
  assert.deepEqual((await call(path, { session: other })).data, [foreign.data]);
  assert.equal((await call(path, { session: member })).headers.get("cache-control"), "private, no-store");
  assert.equal((await assign(post, member, report.data.id)).status, 404);
  await book(post, member);
  await book(spare, member);
  assert.equal((await assign(post, member, foreign.data.id)).status, 404);
  assert.equal((await list(other, report.data.id)).status, 404);
  assert.equal((await assign(post, member, report.data.id)).status, 200);

  assert.deepEqual((await list(member, report.data.id)).data.posts.map((row) => [row.id, row.collectionId]), [[post.id, report.data.id]]);
  assert.deepEqual((await list(member, "unfiled")).data.posts.map((row) => row.id), [spare.id]);
  assert.equal((await call(`/posts/${post.id}`, { session: other })).data.collectionId, undefined);
  assert.equal((await call(path + "/" + report.data.id, { session: other, method: "DELETE" })).status, 404);
  const renamed = await call(path + "/" + report.data.id, { session: member, method: "PATCH", body: { name: "Material de estudo" } });
  assert.equal(renamed.data.name, "Material de estudo");
  const exported = (await call("/me/export", { session: member })).data;
  assert.deepEqual(exported.bookmarkCollections, [renamed.data]);
  assert.equal(exported.bookmarks.find((row) => row.postId === post.id).collectionId, report.data.id);
  assert.equal((await call(path + "/" + report.data.id, { session: member, method: "DELETE" })).status, 204);
  assert.equal((await list(member, report.data.id)).status, 404);
  assert.deepEqual((await list(member, "unfiled")).data.posts.map((row) => row.id).sort(), [post.id, spare.id].sort());

  const fresh = (await make(member, "Outra")).data;
  await assign(post, member, fresh.id);
  await book(post, member, "DELETE");
  await book(post, member);
  assert.equal((await list(member, fresh.id)).data.posts.length, 0);
});

test("busca em salvos ignora acentos, respeita coleções e não revela posts que ficaram privados", async () => {
  const reader = await register("procura-nos-salvos");
  const peer = await register("autora-da-busca");
  const outsider = await register("sem-salvos-na-busca");
  await call("/me/profile", { session: peer, method: "PATCH", body: { name: "Vitória Sá" } });
  const collection = (await call("/bookmark-collections", {
    session: reader, method: "POST", body: { name: "Estudo" },
  })).data;
  const publish = async (content) => (await call("/posts", { session: peer, method: "POST", body: { content } })).data;
  const first = await publish("Revisão de Cálculo");
  const second = await publish("Cálculo experimental");
  const notSaved = await publish("Cálculo não salvo");
  for (const post of [first, second]) {
    assert.equal((await call(`/posts/${post.id}/bookmark`, { session: reader, method: "PUT" })).status, 200);
  }
  await call(`/bookmarks/${first.id}/collection`, {
    session: reader, method: "PUT", body: { collectionId: collection.id },
  });
  const find = (query, extra = {}, session = reader) => call("/bookmarks/search", {
    session, method: "POST", body: { query, ...extra },
  });
  const both = await find(" CALCULO ");
  assert.equal(both.status, 200);
  assert.equal(both.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(both.data.posts.map((row) => row.id).sort(), [first.id, second.id].sort());
  assert.ok(!both.data.posts.some((row) => row.id === notSaved.id));
  assert.deepEqual((await find("vitoria SA", { collection: collection.id })).data.posts.map((row) => row.id), [first.id]);
  assert.deepEqual((await find("@autora-da", { collection: "unfiled" })).data.posts.map((row) => row.id), [second.id]);
  assert.equal((await find("x")).status, 400);
  assert.equal((await find("calc", { collection: collection.id }, outsider)).status, 404);
  assert.deepEqual((await find("calc", {}, outsider)).data.posts, []);
  await call("/me/profile", { session: peer, method: "PATCH", body: { publicProfile: false } });
  assert.deepEqual((await find("calc")).data.posts, []);
  assert.deepEqual((await find("vitoria", { collection: collection.id })).data.posts, []);
});

test("busca em salvos pagina dentro da consulta e não repete resultados", async () => {
  const author = await register("autor-busca-paginada");
  const reader = await register("leitor-busca-paginada");
  const insert = db.prepare("INSERT INTO posts(id,author_id,content,created_at) VALUES (?,?,?,?)");
  const mark = db.prepare("INSERT INTO bookmarks(user_id,post_id,created_at) VALUES (?,?,?)");
  for (let i = 0; i < 24; i++) {
    const postId = `resultado-salvo-${String(i).padStart(2, "0")}`;
    insert.run(postId, author.user.id, `Análise ${i}`, "2026-12-11T12:00:00.000Z");
    mark.run(reader.user.id, postId, "2026-12-11T12:00:00.000Z");
  }
  const search = (before) => call("/bookmarks/search", { session: reader, method: "POST", body: { query: "analise", before } });
  const first = (await search()).data;
  const second = (await search(first.nextCursor)).data;
  assert.equal(first.posts.length, 20);
  assert.equal(second.posts.length, 4);
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.posts, ...second.posts].map((p) => p.id)).size, 24);
});

test("texto alternativo é editável, acompanha rascunhos e só aparece se o anexo estiver acessível", async () => {
  const author = await register("autor-imagem-acessivel");
  const reader = await register("leitor-imagem-acessivel");
  const image = (await upload(author, "private", "image/png", "imagem-de-teste.png")).data;
  const document = (await upload(author, "public", "text/plain", "texto-sem-img.txt")).data;
  const publish = (body) => call("/posts", { session: author, method: "POST", body });
  assert.equal((await publish({ content: "Sem foto", imageAlt: "Pessoa na mesa" })).status, 400);
  assert.equal((await publish({ fileId: document.id, imageAlt: "Pessoa na mesa" })).status, 400);
  assert.equal((await publish({ fileId: image.id, imageAlt: "a".repeat(301) })).status, 400);
  const draft = await call("/me/post-draft", { session: author, method: "PUT", body: {
    content: "Atividade de aula", fileId: image.id, imageAlt: "Duas pessoas observam uma maquete.", revision: null,
  } });
  assert.equal(draft.status, 200);
  const restored = (await call("/me/post-draft", { session: author })).data.draft;
  assert.equal(restored.imageAlt, "Duas pessoas observam uma maquete.");
  assert.equal((await call("/me/post-draft", { session: reader })).data.draft, null);
  const posted = await publish({
    content: restored.content, fileId: restored.fileId, imageAlt: restored.imageAlt, draftRevision: restored.revision,
  });
  assert.equal(posted.status, 201);
  assert.equal(posted.data.imageAlt, restored.imageAlt);
  const route = `/posts/${posted.data.id}`;
  const hidden = await call(route, { session: reader });
  assert.equal(hidden.data.file, null);
  assert.equal(hidden.data.imageAlt, null);
  assert.ok(!JSON.stringify(hidden.data).includes("maquete"));
  assert.equal((await call(route, { session: reader, method: "PATCH", body: { imageAlt: "Não pertence ao leitor", editVersion: 0 } })).status, 404);
  await call(`/files/${image.id}`, { session: author, method: "PATCH", body: { visibility: "public" } });
  assert.equal((await call(route, { session: reader })).data.imageAlt, restored.imageAlt);
  const changed = await call(route, { session: author, method: "PATCH", body: { imageAlt: "A maquete está sobre uma mesa azul.", editVersion: 0 } });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.content, restored.content);
  assert.equal(changed.data.editVersion, 1);
  assert.equal((await call(route, { session: author, method: "PATCH", body: { imageAlt: "Edição antiga", editVersion: 0 } })).status, 409);
  const caption = await call(route, { session: author, method: "PATCH", body: { content: "Novo texto", editVersion: 1 } });
  assert.equal(caption.data.imageAlt, changed.data.imageAlt);
  assert.equal((await call(route, { session: reader })).data.imageAlt, changed.data.imageAlt);
  await call(`/files/${image.id}`, { session: author, method: "DELETE" });
  assert.equal((await call(route, { session: author })).data.imageAlt, null);
});

test("listas de seguidores e seguindo não expõem perfis privados nem dados de contato", async () => {
  const owner = await register("dono-da-rede");
  const hidden = await register("oculto-na-rede");
  const visible = await register("visivel-na-rede");
  const reader = await register("leitor-da-rede");
  const follow = (from, to) => call(`/users/${to.user.id}/follow`, { session: from, method: "POST" });
  for (const [from, to] of [[hidden, owner], [visible, owner], [owner, visible], [owner, hidden]]) {
    assert.equal((await follow(from, to)).status, 200);
  }
  await call("/me/profile", { session: hidden, method: "PATCH", body: { publicProfile: false } });
  const list = (direction, session, target = owner, before) => call(
    `/users/${target.user.username}/network?direction=${direction}${before ? "&before=" + before : ""}`, { session },
  );
  assert.equal((await list("followers")).status, 401);
  const followers = await list("followers", reader);
  assert.equal(followers.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(followers.data.people.map((row) => row.username), [visible.user.username]);
  assert.deepEqual(Object.keys(followers.data.people[0]).sort(), ["avatarUrl", "id", "name", "username"]);
  assert.deepEqual((await list("following", reader)).data.people.map((row) => row.username), [visible.user.username]);
  assert.ok((await list("followers", hidden)).data.people.some((row) => row.id === hidden.user.id), "cada conta pode se ver");
  assert.equal((await list("following", reader, hidden)).status, 404);
  assert.equal((await list("following", hidden, hidden)).status, 200);
  assert.equal((await list("invalido", reader)).status, 400);
  assert.equal((await list("following", reader, owner, "cursor-invalido")).status, 400);
});

test("listas da rede paginam de forma estável, mesmo quando todos os vínculos têm o mesmo horário", async () => {
  const owner = await register("rede-longa");
  const reader = await register("rede-longa-leitor");
  const make = db.prepare("INSERT INTO users(id,name,username,email,password_hash,created_at) VALUES (?,?,?,?,?,?)");
  const follow = db.prepare("INSERT INTO follows(follower_id,following_id,created_at) VALUES (?,?,?)");
  const at = "2026-12-11T12:00:00.000Z";
  for (let i = 0; i < 35; i++) {
    const id = `rede-longa-${String(i).padStart(2, "0")}`;
    make.run(id, id, id, `${id}@example.org`, "sem-login", at);
    follow.run(id, owner.user.id, at);
  }
  const page = (cursor) => call(
    `/users/${owner.user.username}/network?direction=followers${cursor ? "&before=" + cursor : ""}`, { session: reader },
  );
  const first = (await page()).data;
  const second = (await page(first.nextCursor)).data;
  assert.equal(first.people.length, 30);
  assert.equal(second.people.length, 5);
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.people, ...second.people].map((row) => row.id)).size, 35);
  assert.equal(first.people[0].id, "rede-longa-34");
  assert.equal(second.people.at(-1).id, "rede-longa-00");
});

test("silenciar afeta só o Feed da conta e não avisa, bloqueia ou deixa de seguir", async () => {
  const member = await register("silencia-no-feed");
  const muted = await register("perfil-silenciado");
  const other = await register("perfil-nao-silenciado");
  const create = async (session, content) => (await call("/posts", { session, method: "POST", body: { content } })).data;
  const own = await create(muted, "Post do perfil silenciado");
  const older = await create(other, "Post de outra pessoa que só recebeu repost");
  const recent = await create(other, "Post de outra pessoa mais novo");
  const dates = db.prepare("UPDATE posts SET created_at=? WHERE id=?");
  dates.run("2090-01-01T00:00:00.000Z", older.id);
  dates.run("2100-01-01T00:00:00.000Z", recent.id);
  assert.equal((await call(`/posts/${older.id}/repost`, { session: muted, method: "POST" })).status, 200);
  db.prepare("UPDATE reposts SET created_at=? WHERE post_id=? AND user_id=?").run("2200-01-01T00:00:00.000Z", older.id, muted.user.id);
  assert.equal((await call(`/users/${muted.user.id}/follow`, { session: member, method: "POST" })).status, 200);
  assert.equal((await call(`/posts/${own.id}/bookmark`, { session: member, method: "PUT" })).status, 200);
  const route = `/me/feed-mutes/${muted.user.id}`;
  const feed = async (session, scope = "community") => (await call(`/feed?scope=${scope}`, { session })).data;
  const before = (await feed(member)).map((row) => row.id);
  assert.ok(before.indexOf(older.id) < before.indexOf(recent.id));
  const notices = (await call("/notifications", { session: muted })).data.length;

  assert.equal((await call(route, { method: "PUT" })).status, 401);
  assert.equal((await call(`/me/feed-mutes/${member.user.id}`, { session: member, method: "PUT" })).status, 400);
  assert.deepEqual((await call(route, { session: member, method: "PUT" })).data, { feedMuted: true });
  assert.equal((await call(route, { session: member, method: "PUT" })).status, 200);
  const after = (await feed(member)).map((row) => row.id);
  assert.ok(!after.includes(own.id));
  assert.ok(after.includes(older.id) && after.indexOf(older.id) > after.indexOf(recent.id));
  assert.ok(!(await feed(member, "following")).some((row) => row.id === own.id));
  assert.ok((await feed(other)).some((row) => row.id === own.id));
  const profile = (await call(`/users/${muted.user.username}`, { session: member })).data;
  assert.equal(profile.feedMuted, true);
  assert.equal(profile.isFollowing, true);
  assert.equal((await call(`/users/${muted.user.username}`, { session: other })).data.feedMuted, false);
  assert.equal((await call("/notifications", { session: muted })).data.length, notices);
  assert.ok((await call("/bookmarks", { session: member })).data.posts.some((row) => row.id === own.id));
  assert.equal((await call("/messages", { session: member, method: "POST", body: { to: muted.user.id, text: "Ainda posso conversar" } })).status, 201);
  assert.deepEqual((await call("/me/feed-mutes", { session: other })).data, []);

  assert.equal((await call(route, { session: member, method: "DELETE" })).status, 200);
  assert.ok((await feed(member, "following")).some((row) => row.id === own.id));
  await call(route, { session: member, method: "PUT" });
  await call("/me/profile", { session: muted, method: "PATCH", body: { publicProfile: false } });
  assert.deepEqual((await call("/me/feed-mutes", { session: member })).data, [{ id: muted.user.id, name: null, username: null }]);
  assert.equal((await call(route, { session: member, method: "DELETE" })).status, 200);
  assert.deepEqual((await call("/me/feed-mutes", { session: member })).data, []);
});

test("respostas ficam ligadas ao comentário daquele post e avisam só o autor do comentário", async () => {
  const publisher = await register("autor-do-post-respostas");
  const commenter = await register("autor-do-comentario");
  const responder = await register("responde-comentario");
  const create = async () => (await call("/posts", { session: publisher, method: "POST", body: {
    content: "Post para discussão",
  } })).data;
  const post = await create(), different = await create();
  const path = (item) => `/posts/${item.id}/comments`;
  const send = (item, session, text, parentId) => call(path(item), { session, method: "POST", body: { text, parentId } });

  const first = await send(post, commenter, "Comentário com uma pergunta");
  const second = await send(post, responder, "Outro comentário normal");
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal((await send(different, responder, "Tentativa em outro post", first.data.id)).status, 404);
  assert.equal((await send(post, responder, "Inválido", { id: first.data.id })).status, 400);
  const response = await send(post, responder, "Resposta à pergunta", first.data.id);
  assert.equal(response.status, 201);
  assert.equal(response.data.parent_id, first.data.id);
  assert.equal((await send(post, commenter, "Segundo nível não permitido", response.data.id)).status, 404);

  const thread = await call(path(post), { session: publisher });
  assert.equal(thread.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(thread.data.map(({ text, parentId }) => [text, parentId]), [
    ["Comentário com uma pergunta", null], ["Outro comentário normal", null], ["Resposta à pergunta", first.data.id],
  ]);
  assert.equal((await call(`/posts/${post.id}`, { session: publisher })).data.comments, 3);
  const target = (await call("/notifications", { session: commenter })).data;
  assert.deepEqual(target.map((row) => row.message), ["respondeu ao seu comentário."]);
  assert.deepEqual(target[0].target, { kind: "post", id: post.id, comments: true, commentId: response.data.id });
  assert.equal((await call("/notifications", { session: publisher })).data.length, 2);
  assert.equal((await call("/me/export", { session: responder })).data.comments.find((row) => row.id === response.data.id).parentId, first.data.id);
  await call("/me/profile", { session: publisher, method: "PATCH", body: { publicProfile: false } });
  assert.equal((await call(path(post), { session: responder })).status, 404);
  assert.equal((await send(post, responder, "Post agora privado", first.data.id)).status, 404);
});

test("só o autor edita o comentário, com versão concorrente e sem disparar novo aviso", async () => {
  const author = await register("autor-edita-coment");
  const commenter = await register("edita-o-comentario");
  const other = await register("nao-edita-coment");
  const post = (await call("/posts", { session: author, method: "POST", body: { content: "Post para editar comentários" } })).data;
  const base = `/posts/${post.id}/comments`;
  const original = (await call(base, { session: commenter, method: "POST", body: { text: "Texto inicial" } })).data;
  const answer = (await call(base, { session: other, method: "POST", body: { text: "Resposta mantida", parentId: original.id } })).data;
  const route = base + "/" + original.id;
  const edit = (session, value, editVersion) => call(route, { session, method: "PATCH", body: { text: value, editVersion } });
  assert.equal((await edit(undefined, "Anônimo", 0)).status, 401);
  assert.equal((await edit(author, "Dono do post não edita outros", 0)).status, 404);
  assert.equal((await edit(other, "Outra conta", 0)).status, 404);
  assert.equal((await edit(commenter, "", 0)).status, 400);
  assert.equal((await edit(commenter, "Sem versão", undefined)).status, 400);
  const noop = await edit(commenter, "Texto inicial", 0);
  assert.equal(noop.data.editedAt, null);
  assert.equal(noop.data.editVersion, 0);
  const changed = await edit(commenter, "Texto corrigido", 0);
  assert.equal(changed.status, 200);
  assert.equal(changed.data.editVersion, 1);
  assert.ok(changed.data.editedAt);
  assert.equal((await edit(commenter, "Aba atrasada", 0)).data.code, "COMMENT_EDIT_CONFLICT");
  const listed = (await call(base, { session: other })).data;
  assert.deepEqual(listed.map(({ text, parentId }) => [text, parentId]), [["Texto corrigido", null], ["Resposta mantida", original.id]]);
  assert.equal(listed[1].id, answer.id);
  assert.equal((await call("/notifications", { session: author })).data.length, 1);
  assert.equal((await call("/notifications", { session: commenter })).data.length, 1);
});

test("apagar o próprio comentário tira texto e autoria, mas preserva respostas já enviadas", async () => {
  const publisher = await register("dono-post-apaga");
  const writer = await register("dona-comentario-apaga");
  const reader = await register("leitor-com-resposta");
  const post = (await call("/posts", { session: publisher, method: "POST", body: { content: "Discussão testável" } })).data;
  const base = `/posts/${post.id}/comments`;
  const root = (await call(base, { session: writer, method: "POST", body: { text: "Conteúdo que deixa de aparecer" } })).data;
  const leaf = (await call(base, { session: reader, method: "POST", body: { text: "Resposta que fica", parentId: root.id } })).data;
  const remove = (comment, session) => call(base + "/" + comment.id, { session, method: "DELETE" });
  assert.equal((await remove(root)).status, 401);
  assert.equal((await remove(root, publisher)).status, 404);
  assert.equal((await remove(root, reader)).status, 404);
  assert.equal((await remove(root, writer)).status, 204);
  assert.equal((await remove(root, writer)).status, 204);
  const rows = (await call(base, { session: reader })).data;
  assert.deepEqual(rows.find((row) => row.id === root.id), { id: root.id, parentId: null, deleted: true });
  assert.equal(rows.find((row) => row.id === leaf.id).text, "Resposta que fica");
  assert.equal((await call(`/posts/${post.id}`, { session: reader })).data.comments, 1);
  assert.ok(!JSON.stringify(rows).includes(writer.user.username));
  assert.ok(!(await call("/me/export", { session: writer })).data.comments.some((row) => row.id === root.id));
  assert.equal(db.prepare("SELECT text FROM comments WHERE id=?").get(root.id).text, "");
  const patch = await call(base + "/" + root.id, { session: writer, method: "PATCH", body: { text: "Não volta", editVersion: 0 } });
  assert.equal(patch.status, 404);
  assert.equal((await call(base, { session: reader, method: "POST", body: { text: "Resposta tardia", parentId: root.id } })).status, 404);
  assert.equal((await remove(leaf, reader)).status, 204);
  assert.deepEqual((await call(base, { session: reader })).data, []);
  assert.equal((await call(`/posts/${post.id}`, { session: reader })).data.comments, 0);
});

test("o indicador do topo usa a mesma visibilidade e filtros do Feed", async () => {
  const reader = await register("leitor-aviso-do-feed");
  const followed = await register("autor-que-e-seguido");
  const outsider = await register("autor-que-nao-segue");
  const hidden = await register("perfil-reservado-feed");
  async function make(owner, content, at) {
    const result = await call("/posts", { session: owner, method: "POST", body: { content } });
    assert.equal(result.status, 201);
    db.prepare("UPDATE posts SET created_at=? WHERE id=?").run(at, result.data.id);
    return result.data;
  }
  const check = (scope) => call(`/feed/head?scope=${scope}`, { session: reader });
  const page = (scope) => call(`/feed?scope=${scope}`, { session: reader });
  const which = (head) => JSON.parse(Buffer.from(head, "base64url").toString("utf8"))[1];
  assert.equal((await call("/feed/head")).status, 401);
  assert.equal((await check("outra")).status, 400);
  assert.equal((await check("following")).data.head, "empty");
  assert.equal((await page("following")).headers.get("x-feed-head"), "empty");
  await call(`/users/${followed.user.id}/follow`, { session: reader, method: "POST" });
  const oldest = await make(followed, "Post de quem sigo", "2300-01-01T00:00:00.000Z");
  const newest = await make(outsider, "Post público de outra conta", "2310-01-01T00:00:00.000Z");
  await call("/me/profile", { session: hidden, method: "PATCH", body: { publicProfile: false } });
  await make(hidden, "Post que não pode aparecer no indicador", "2320-01-01T00:00:00.000Z");
  for (const [scope, expected] of [["community", newest.id], ["following", oldest.id]]) {
    const result = await check(scope);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Object.keys(result.data), ["head"]);
    assert.equal(which(result.data.head), expected);
    assert.equal((await page(scope)).headers.get("x-feed-head"), result.data.head);
  }
  await call(`/me/feed-mutes/${outsider.user.id}`, { session: reader, method: "PUT" });
  assert.equal(which((await check("community")).data.head), oldest.id);
  await call(`/posts/${oldest.id}`, { session: followed, method: "DELETE" });
  assert.equal((await check("following")).data.head, "empty");
});

test("repeat chat sends return the original message and notify only once", async () => {
  const from = await register("retryfrom");
  const to = await register("retryto");
  const another = await register("retryother");
  const existingFile = await upload(from);
  assert.equal(existingFile.status, 201);
  const key = "ab".repeat(16);
  const send = (session, body, keyValue = key) => call("/messages", {
    session, method: "POST", body, headers: { "X-Message-Key": keyValue },
  });
  const payload = { to: to.user.id, text: "Uma mensagem", attachmentFileId: existingFile.data.id };
  const attempts = await Promise.all([send(from, payload), send(from, payload)]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 201]);
  const [first, second] = attempts;
  assert.equal(first.data.id, second.data.id);
  assert.equal(first.data.attachment.downloadUrl, `/api/messages/attachments/${first.data.id}/download`);
  assert.deepEqual(second.data.attachment, first.data.attachment);
  assert.equal(second.data.payload_hash, undefined);
  const history = await call(`/messages/${from.user.id}`, { session: to });
  assert.deepEqual(history.data.map((message) => message.id), [first.data.id]);
  const notices = await call("/notifications", { session: to });
  assert.equal(notices.data.filter((n) => n.type === "message").length, 1);
  assert.equal((await send(from, { ...payload, text: "Texto diferente" })).status, 409);
  assert.equal((await send(from, { ...payload, attachmentFileId: null })).status, 409);
  assert.equal((await send(from, { ...payload, to: another.user.id })).status, 409);
  assert.equal((await send(from, { ...payload, replyToId: first.data.id })).status, 409);
  assert.equal((await send(from, payload, "invalid")).status, 400);
  assert.equal((await send(another, { to: to.user.id, text: "Mesma chave, outra pessoa" })).status, 201);
  const revoke = await call(`/messages/attachments/${first.data.id}`, { session: from, method: "DELETE" });
  assert.equal(revoke.status, 204);
  const retry = await send(from, payload);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.data.attachment, { unavailable: true });
});

test("muting a chat skips only that account's new notifications, not delivery or unread counts", async () => {
  const sender = await register("silencia-chat-envia");
  const reader = await register("silencia-chat-recebe");
  const outsider = await register("silencia-chat-outra");
  const send = (session, to, text) => call("/messages", { session, method: "POST", body: { to: to.user.id, text } });
  const put = (session, method = "PUT") =>
    call(`/conversations/${sender.user.id}/mute`, { session, method });
  const list = async (session) => (await call("/conversations", { session })).data;
  const countNotices = async (session) => (await call("/notifications", { session })).data
    .filter((notice) => notice.type === "message").length;
  assert.equal((await put()).status, 401);
  assert.equal((await put(reader)).status, 404);
  assert.equal((await send(sender, reader, "Antes")).status, 201);
  assert.equal((await put(reader)).status, 204);
  assert.equal((await put(reader)).status, 204);
  assert.equal((await list(reader))[0].muted, true);
  assert.equal((await list(sender))[0].muted, false);
  assert.equal((await send(sender, reader, "Durante")).status, 201);
  assert.equal((await list(reader))[0].lastText, "Durante");
  assert.equal((await list(reader))[0].unreadCount, 2);
  assert.equal(await countNotices(reader), 1);
  assert.equal((await send(outsider, reader, "Outra conversa")).status, 201);
  assert.equal((await send(reader, sender, "A direção oposta continua com aviso")).status, 201);
  assert.equal(await countNotices(reader), 2);
  assert.equal(await countNotices(sender), 1);
  assert.equal((await put(reader, "DELETE")).status, 204);
  assert.equal((await send(sender, reader, "Depois")).status, 201);
  assert.equal(await countNotices(reader), 3);
  assert.equal((await list(reader)).find((row) => row.id === sender.user.id).muted, false);
});

test("pinned chats sort privately, are reversible, and are limited to five existing conversations", async () => {
  const me = await register("fixa-minha-conta");
  const people = await Promise.all(Array.from({ length: 6 }, (_, i) => register("fixa-contato-" + i)));
  const noChat = await register("fixa-sem-conversa");
  const seed = db.prepare("INSERT INTO messages (id,sender_id,receiver_id,text,created_at) VALUES (?,?,?,?,?)");
  for (const [i, person] of people.entries())
    seed.run(`fixar-chat-${i}`, person.user.id, me.user.id, "Mensagem", `2026-01-0${i + 1}T00:00:00.000Z`);
  const pin = (person, session = me, method = "PUT") =>
    call(`/conversations/${person.user.id}/pin`, { session, method });
  const list = async (session) => (await call("/conversations", { session })).data;
  assert.equal((await pin(people[0], null)).status, 401);
  assert.equal((await pin(noChat)).status, 404);
  assert.equal((await list(me))[0].id, people[5].user.id);
  assert.equal((await pin(people[0])).status, 204);
  assert.equal((await pin(people[0])).status, 204);
  assert.equal((await list(me))[0].id, people[0].user.id);
  assert.equal((await list(me))[0].pinned, true);
  assert.equal((await list(people[0]))[0].pinned, false);
  for (const person of people.slice(1, 5)) assert.equal((await pin(person)).status, 204);
  assert.equal((await pin(people[5])).status, 409);
  assert.equal((await pin(people[4])).status, 204, "repetir a fixação no limite não falha");
  assert.equal((await pin(people[0], me, "DELETE")).status, 204);
  assert.equal((await list(me)).find((row) => row.id === people[0].user.id).pinned, false);
  assert.equal((await pin(people[5])).status, 204);
  assert.equal((await list(me))[0].id, people[5].user.id);
  assert.equal((await call("/notifications", { session: people[0] })).data.length, 0);
  assert.equal((await call("/conversations/unread", { session: me })).data.count, 6);
});

test("conversation badges count only incoming messages and clear only the viewed conversation", async () => {
  const first = await register("unreadfirst");
  const second = await register("unreadsecond");
  const me = await register("unreadme");
  const send = async (from, to, text) => assert.equal((await call("/messages", {
    session: from, method: "POST", body: { to: to.user.id, text },
  })).status, 201);
  await send(first, me, "Primeira");
  await send(first, me, "Segunda");
  await send(second, me, "Outra conversa");
  await send(me, first, "Saída");
  async function counts(session) {
    const res = await call("/conversations", { session });
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    return Object.fromEntries(res.data.map((row) => [row.id, row.unreadCount]));
  }
  assert.deepEqual(await counts(me), { [first.user.id]: 2, [second.user.id]: 1 });
  assert.deepEqual(await counts(first), { [me.user.id]: 1 });
  assert.deepEqual(await counts(stranger), {});
  const opened = await call(`/messages/${first.user.id}`, { session: me });
  assert.equal(opened.headers.get("x-messages-read"), "1");
  assert.deepEqual(await counts(me), { [first.user.id]: 0, [second.user.id]: 1 });
  assert.deepEqual(await counts(first), { [me.user.id]: 1 });
  const again = await call(`/messages/${first.user.id}`, { session: me });
  assert.equal(again.headers.get("x-messages-read"), null);
});

test("unread inbox total counts conversations, is private, and is independent of notification settings", async () => {
  const incoming = await register("badgeincoming");
  const another = await register("badgeanother");
  const account = await register("badgeaccount");
  const send = async (from, to) => assert.equal((await call("/messages", {
    session: from, method: "POST", body: { to: to.user.id, text: "Recado do menu" },
  })).status, 201);
  const badge = async (session, expected) => {
    const result = await call("/conversations/unread", { session });
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(result.data, { count: expected });
  };
  assert.equal((await call("/conversations/unread")).status, 401);
  await badge(account, 0);
  assert.equal((await call("/me/notification-preferences", {
    session: account, method: "PATCH", body: { message: false },
  })).status, 200);
  await send(incoming, account);
  await send(incoming, account);
  await send(another, account);
  await badge(account, 2);
  await badge(incoming, 0);
  await badge(stranger, 0);
  await call(`/messages/${incoming.user.id}`, { session: account });
  await badge(account, 1);
  await call(`/messages/${another.user.id}`, { session: account });
  await badge(account, 0);
});

test("comment reports hide the reporter, obey visibility and let moderation remove one comment without removing replies", async () => {
  const publisher = await register("reportpostuser");
  const writer = await register("reportcommentuser");
  const observer = await register("reportobserver");
  const second = await register("reportcommentsecond");
  const create = await call("/posts", { session: publisher, method: "POST", body: { content: "Debate preservado" } });
  const postId = create.data.id;
  const comments = `/posts/${postId}/comments`;
  const add = async (session, body) => {
    const response = await call(comments, { session, method: "POST", body });
    assert.equal(response.status, 201);
    return response.data.id;
  };
  const root = await add(writer, { text: "Comentário para analisar" });
  const reply = await add(second, { text: "Resposta que permanece", parentId: root });
  const report = (session, target = root, post = postId) => call(`/posts/${post}/comments/${target}/report`, {
    session, method: "POST", body: { category: "harassment", details: "Revisar por favor" },
  });
  assert.equal((await report(writer)).status, 400);
  assert.equal((await report(observer, root, "outro-post")).status, 404);
  assert.equal((await report(observer)).status, 201);
  assert.equal((await report(observer)).status, 200);
  assert.equal((await report(observer, reply)).status, 201);
  const stored=db.prepare("SELECT details,content_snapshot,sealed FROM comment_reports WHERE comment_id=?").get(root);
  assert.equal(stored.details,"");
  assert.equal(stored.content_snapshot,null);
  assert.ok(stored.sealed && !stored.sealed.includes("Revisar por favor"));
  assert.equal((await call("/moderation/reports", { session: publisher })).status, 403);
  const queue = async () => (await call("/moderation/reports", { session: staff })).data;
  let row = (await queue()).find((item) => item.id === root);
  assert.equal(row.kind, "comment");
  assert.equal(row.count, 1);
  assert.equal(row.excerpt, "Comentário para analisar");
  assert.ok(!JSON.stringify(row).includes(observer.user.id));
  assert.ok(!JSON.stringify(row).includes(observer.user.username));
  await call("/me/profile", { session: publisher, method: "PATCH", body: { publicProfile: false } });
  assert.equal((await report(stranger)).status, 404);
  row = (await queue()).find((item) => item.id === root);
  assert.equal(row.excerpt, null);
  assert.equal(row.reports[0].excerpt, null);
  const review = (session, id, action) => call(`/moderation/comment-reports/${id}/${action}`, {
    session, method: "POST", body: { reason: "Revisão de comentário" },
  });
  assert.equal((await review(observer, root, "remove")).status, 403);
  assert.equal((await review(staff, reply, "close")).status, 204);
  assert.equal((await review(staff, root, "remove")).status, 204);
  assert.equal((await review(staff, root, "remove")).status, 404);
  assert.ok(!(await queue()).some((item) => item.id === root || item.id === reply));
  const rows = (await call(comments, { session: publisher })).data;
  assert.deepEqual(rows.find((item) => item.id === root), { id: root, parentId: null, deleted: true });
  assert.equal(rows.find((item) => item.id === reply).text, "Resposta que permanece");
  const history = (await call("/moderation/log", { session: staff })).data;
  assert.ok(history.some((entry) => entry.action === "remove-comment" && entry.post_id === postId && entry.comment_id === root));
});

test("text preview is permission-checked and caps bytes without cutting a UTF-8 character", async () => {
  const author = await register("preview-text-author");
  const visitor = await register("preview-text-visitor");
  const prefix = "<b>texto literal</b>\n";
  const baseText = prefix + "x".repeat(65536 - Buffer.byteLength(prefix) - 1);
  const contents = baseText + "🌳fim";
  const form = new FormData();
  form.set("visibility", "private");
  form.set("file", new Blob([contents], { type: "text/plain" }), "notas.txt");
  const uploadResponse = await fetch(base + "/api/files/upload", { method: "POST",
    headers: { Authorization: `Bearer ${author.token}` }, body: form });
  assert.equal(uploadResponse.status, 201);
  const file = await uploadResponse.json();
  const route = file.previewUrl.slice(4);
  assert.equal((await call(route)).status, 401);
  assert.equal((await call(route, { session: visitor })).status, 403);
  const preview = await call(route, { session: author });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.match(preview.headers.get("content-type"), /application\/json/);
  assert.deepEqual(preview.data, { text: baseText, truncated: true });
  const small = await upload(author);
  assert.equal(small.status, 201);
  const exact = await call(small.data.previewUrl.slice(4), { session: author });
  assert.deepEqual(exact.data, { text: "file contents", truncated: false });
});

test("moving multiple files updates only folders and rejects mixed owners without a partial move", async () => {
  const author = await register("folder-move-owner");
  const visitor = await register("folder-move-other");
  const first = (await upload(author, "private", "text/plain", "primeiro.txt")).data;
  const second = (await upload(author, "public", "text/plain", "segundo.txt")).data;
  const other = (await upload(visitor, "public", "text/plain", "alheio.txt")).data;
  const move = (ids, folder) => call("/files/batch/folder", {
    session: author, method: "PATCH", body: { ids, folder },
  });
  const files = async () => (await call("/files", { session: author })).data;
  assert.equal((await move([first.id, other.id], "Sem efeito")).status, 404);
  assert.ok((await files()).every((file) => file.folder === ""));
  assert.equal((await move([first.id, first.id], "Duplicado")).status, 400);
  assert.equal((await move([first.id], null)).status, 400);
  const result = await move([first.id, second.id], "  Faculdade  ");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.data, { moved: 2, folder: "Faculdade" });
  for (const file of await files()) {
    const original = file.id === first.id ? first : second;
    assert.deepEqual(file, { ...original, folder: "Faculdade" });
  }
  assert.equal((await move([first.id], "")).status, 200);
  assert.equal((await files()).find((file) => file.id === first.id).folder, "");
  const forbidden = await call(first.downloadUrl.slice(4), { session: visitor });
  assert.equal(forbidden.status, 403);
});

test("folder rename keeps files and permissions intact and refuses to merge", async () => {
  const author = await register("rename-owner");
  const stranger = await register("rename-stranger");
  const add = async (session, folder, visibility, name) => {
    const form = new FormData();
    form.set("file", new Blob(["arquivo"], { type: "text/plain" }), name);
    form.set("folder", folder);
    form.set("visibility", visibility);
    const response = await fetch(base + "/api/files/upload", {
      method: "POST", headers: { Authorization: `Bearer ${session.token}` }, body: form,
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const one = await add(author, "Material", "private", "um.txt");
  const two = await add(author, "Material", "public", "dois.txt");
  const existing = await add(author, "Outra", "followers", "três.txt");
  const untouched = await add(stranger, "Material", "public", "quatro.txt");
  const rename = (from, to, session = author) => call("/files/folders/rename", {
    session, method: "PATCH", body: { from, to },
  });
  assert.equal((await rename("Material", "Outra")).status, 409);
  assert.equal((await rename("Material", "")).status, 400);
  assert.equal((await rename("Inexistente", "Novo")).status, 404);
  const result = await rename("Material", " Aulas ");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.data, { folder: "Aulas", renamed: 2 });
  const files = (await call("/files", { session: author })).data;
  for (const item of [one, two]) assert.deepEqual(files.find((f) => f.id === item.id), { ...item, folder: "Aulas" });
  assert.deepEqual(files.find((f) => f.id === existing.id), existing);
  assert.deepEqual((await call("/files", { session: stranger })).data, [untouched]);
});

test("notifications paginate a stable private history even when timestamps match", async () => {
  const reader = await register("archive-reader");
  const other = await register("archive-other");
  const insert = db.prepare("INSERT INTO notifications (id,user_id,actor_id,type,message,link,created_at) VALUES (?,?,?,?,?,?,?)");
  const timestamp = "2026-03-01T10:00:00.000Z";
  for (let index = 0; index < 53; index++) insert.run(`notice-${String(index).padStart(2,"0")}`, reader.user.id, other.user.id,
    "comment", `Aviso ${index}`, "", timestamp);
  insert.run("notice-foreign", other.user.id, reader.user.id, "comment", "Não visível", "", timestamp);
  const head = await call("/notifications", { session: reader });
  assert.equal(head.data.length, 50);
  assert.equal(head.headers.get("x-next-cursor"), "notice-03");
  insert.run("notice-new", reader.user.id, other.user.id, "comment", "Novo durante a consulta", "", "2026-03-02T00:00:00.000Z");
  const older = await call("/notifications?before=notice-03", { session: reader });
  assert.deepEqual(older.data.map(({id}) => id), ["notice-02","notice-01","notice-00"]);
  assert.equal(older.headers.get("x-next-cursor"), null);
  assert.equal((await call("/notifications?before=notice-03", { session: other })).status, 400);
  assert.equal((await call("/notifications?before=notice-foreign", { session: reader })).status, 400);
});

test("notification count includes older unread items and remains private to the account", async () => {
  const reader = await register("unread-total-reader");
  const other = await register("unread-total-other");
  const insert = db.prepare("INSERT INTO notifications (id,user_id,type,message,link,created_at,read_at) VALUES (?,?,?,?,?,?,?)");
  for (let i=0; i<55; i++) {
    const old = i < 5;
    const when = old ? "2026-01-02T00:00:00.000Z" : "2026-01-03T00:00:00.000Z";
    insert.run(`total-notice-${i}`, reader.user.id, "comment", "Teste", "", when, old ? null : when);
  }
  const get = (session = reader) => call("/notifications", { session, headers: { Origin: "http://localhost:5173" } });
  const first = await get();
  assert.equal(first.data.length, 50);
  assert.equal(first.data.filter((row) => !row.read).length, 0);
  assert.equal(first.headers.get("x-notifications-unread"), "5");
  assert.match(first.headers.get("access-control-expose-headers"), /X-Notifications-Unread/i);
  assert.equal((await get(other)).headers.get("x-notifications-unread"), "0");
  assert.equal((await call("/notifications/total-notice-0/read", { session: reader, method: "PUT" })).status, 200);
  assert.equal((await get()).headers.get("x-notifications-unread"), "4");
  assert.equal((await call("/notifications/read", { session: reader, method: "POST" })).status, 200);
  assert.equal((await get()).headers.get("x-notifications-unread"), "0");
});

test("a API respeita idioma em falhas de sessão e JSON sem mudar os códigos HTTP",async()=>{
  const headers={"Accept-Language":"en"};
  const noSession=await call("/me",{headers});
  assert.equal(noSession.status,401);
  assert.equal(noSession.data.error,"Sign in to continue.");
  const broken=await call("/auth/login",{headers,method:"POST",rawBody:"{"});
  assert.equal(broken.status,400);
  assert.equal(broken.data.error,"Invalid JSON.");
  const old=await call("/me",{headers:{"Accept-Language":"pt-BR"}});
  assert.equal(old.data.error,"Faça login para continuar.");
});
