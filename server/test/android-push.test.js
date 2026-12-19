import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { installAndroidPush } from "../src/android-push.js";
import { migrate } from "../src/migrations.js";

async function setup(t, send) {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,banned_at TEXT,suspended_until TEXT)");
  migrate(db);
  for (const id of ["me", "other"]) {
    db.prepare("INSERT INTO users(id) VALUES(?)").run(id);
    db.prepare("INSERT INTO sessions(id,user_id,device,created_at,expires_at,revoked_at,last_seen) VALUES(?,?,?,0,?,NULL,0)").run(id, id, "device", Date.now() + 60000);
  }
  const auth = (req, res, next) => {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.user = { id: req.headers.authorization, jti: req.headers.authorization };
    next();
  };
  const app = express();
  app.use(express.json());
  const notify = installAndroidPush(app, { db, send, auth, secret: randomBytes(32) });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); db.close(); });
  const request = (user, method = "GET", token) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/me/android-push`, {
      method, headers: { Authorization: user, "Content-Type": "application/json" },
      body: token && JSON.stringify({ token }),
    });
  return { db, request, notify };
}

test("Android opt-in requires FCM configuration, authentication and a live session", async (t) => {
  const { request } = await setup(t, null);
  assert.equal((await request("")).status, 401);
  assert.deepEqual(await (await request("me")).json(), { available: false, enabled: false });
  assert.equal((await request("me", "PUT", randomBytes(48).toString("hex"))).status, 503);
});

test("Android registration is encrypted, migrates devices and stops on revocation", async (t) => {
  const delivered = [];
  const { db, request, notify } = await setup(t, async (message) => { delivered.push(message); });
  const token = randomBytes(48).toString("hex");
  assert.equal((await request("unknown", "PUT", token)).status, 403);
  assert.equal((await request("me", "PUT", "invalid")).status, 400);
  assert.equal((await request("me", "PUT", token)).status, 204);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM android_push").get()).includes(token));
  assert.equal((await (await request("me")).json()).enabled, true);
  assert.equal((await (await request("other")).json()).enabled, false);
  await notify("other");
  assert.equal(delivered.length, 0);
  await Promise.all([notify("me"), notify("me")]);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].token, token);
  assert.deepEqual(delivered[0].notification, { title: "DataTree", body: "Você tem novas notificações." });
  await request("other", "PUT", token);
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, false);
  assert.equal(delivered.length, 1);
  await notify("other");
  assert.equal(delivered.length, 2);
  db.exec("UPDATE sessions SET revoked_at=1 WHERE id='other'");
  await notify("other");
  assert.equal(delivered.length, 2);
  assert.equal(db.prepare("SELECT * FROM android_push").get(), undefined);
});

test("Android push ignores restricted and expired accounts, handles unsubscribe and provider invalidation", async (t) => {
  const { db, request, notify } = await setup(t, async () => "remove");
  const register = () => request("me", "PUT", randomBytes(48).toString("hex"));
  await register();
  db.exec("UPDATE users SET banned_at='now'");
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, true);
  db.exec("UPDATE users SET banned_at=NULL");
  await notify("me");
  assert.equal((await (await request("me")).json()).enabled, false);
  await register();
  assert.equal((await request("me", "DELETE")).status, 204);
  assert.equal((await (await request("me")).json()).enabled, false);
  await register();
  db.exec("UPDATE sessions SET expires_at=1");
  await notify("me");
  assert.deepEqual(await (await request("me")).json(), { available: false, enabled: false });
});
