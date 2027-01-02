import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseSpaceCatalog } from "../src/space-extensions.js";
import { migrateSpaces } from "../src/space-schema.js";

test("catálogo exige métricas declarativas e invalida consentimentos quando o manifesto muda", () => {
  const item = { id: "foco", version: 2, name: "Foco", metrics: ["tasks.open"] };
  for (const extra of [{ url: "https://example.org" }, { script: "window" }, { metrics: [] },
    { metrics: ["constructor"] }, { metrics: ["tasks.open", "tasks.open"] }, { name: "<img>" }])
    assert.throws(() => parseSpaceCatalog([{ ...item, ...extra }]), /Catálogo/);
  assert.throws(() => parseSpaceCatalog([item, item]), /Catálogo/);
  const manifest = (patch) => parseSpaceCatalog([{ ...item, ...patch }]).get(item.id);
  const initial = manifest({});
  assert.notEqual(initial.revision, manifest({ version: 3 }).revision);
  const updated = manifest({ metrics: ["tasks.overdue"] });
  assert.notEqual(initial.revision, updated.revision);
  assert.deepEqual(updated.permissions.map(({ key }) => key), ["tasks.dates", "tasks.status"]);
});

test("ativação local, isolamento por espaço e participante, revogação e transferência", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dt-ext-"));
  Object.assign(process.env, {
    DATA_DIR: join(dir, "db"), UPLOAD_DIR: join(dir, "files"), SEED_DEMO: "false", NODE_ENV: "test",
    DATATREE_USE_LOCAL_ENV: "false", DATATREE_S3_ENABLED: "0", DATATREE_FCM_CREDENTIALS: "",
    REDIS_URL: "", JWT_SECRET: randomUUID(),
  });
  const { app, db, closeEvents } = await import("../src/server.js");
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    closeEvents();
    server.closeAllConnections();
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/api";
  async function call(who, path, method = "GET", body, status = method === "GET" ? 200 : 204) {
    const response = await fetch(url + path, {
      method,
      headers: { "Content-Type": "application/json", ...(who && { Authorization: "Bearer " + who.token }) },
      body: JSON.stringify(body),
    });
    const data = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text();
    assert.equal(response.status, status, method + " " + path + " " + (data?.error || response.status));
    return data;
  }
  const password = randomUUID();
  const register = (username) => call(null, "/auth/register", "POST", {
    username, name: username, email: username + "@example.org", password,
  }, 201);
  const owner = await register("dona"), peer = await register("participante"), third = await register("outro");
  const create = async (name) => "/spaces/" + (await call(owner, "/spaces", "POST", {
    kind: "group", name, public: true,
  }, 201)).id;
  const space = await create("Equipe"), other = await create("Outro");
  const catalog = async (user, path = space) => (await call(user, path)).extensions;
  assert.deepEqual(await catalog(peer), []);
  await call(peer, space + "/membership", "PUT");
  assert.deepEqual(await catalog(peer), []);
  const [tasks, community] = await catalog(owner);
  assert.equal(tasks.active, false);
  assert.deepEqual(tasks.values, []);
  const route = space + "/extensions/";
  const activate = (item) => ({ revision: item.revision, permissions: item.permissions.map(({ key }) => key) });
  const proof = activate(tasks), target = route + tasks.id;
  await call(null, target, "PUT", proof, 401);
  await call(peer, target, "PUT", proof, 403);
  await call(owner, route + "unknown", "PUT", proof, 404);
  await call(owner, target, "PUT", { ...proof, revision: "stale" }, 409);
  await call(owner, target, "PUT", { ...proof, permissions: ["tasks.status"] }, 403);
  await call(owner, target, "PUT", { ...proof, permissions: [...proof.permissions, "write"] }, 403);
  await Promise.all([1, 2].map(() => call(owner, target, "PUT", proof)));
  assert.equal(db.prepare("SELECT count(*) n FROM space_extensions").get().n, 1);
  migrateSpaces(db);
  assert.equal((await catalog(owner, other))[0].active, false);
  assert.deepEqual(await catalog(third), []);
  await call(third, space + "/membership", "PUT");
  const add = (user, kind, options) => call(user, space + "/entries", "POST", { kind, text: "Conteúdo", ...options }, 201);
  await add(third, "task", { startsAt: "2020-01-01T00:00:00.000Z" });
  const task = await add(peer, "task");
  await call(peer, space + "/entries/" + task.id + "/task", "PUT", { done: true });
  await call(peer, "/messages/blocks/" + third.user.id, "PUT", undefined, 200);
  const numbers = (item) => item.values.map((v) => v.value);
  assert.deepEqual(numbers((await catalog(owner))[0]), [1, 1, 1]);
  assert.deepEqual(numbers((await catalog(peer))[0]), [0, 0, 1]);
  assert.deepEqual(numbers((await catalog(owner, space + "?kind=event"))[0]), [0, 0, 0]);
  await call(owner, route + community.id, "PUT", activate(community));
  await add(owner, "event", { startsAt: "2100-01-01T00:00:00.000Z", sharePublicly: true });
  const poll = await add(owner, "poll", { options: ["Sim", "Não"] });
  await call(peer, space + "/entries/" + poll.id + "/vote", "PUT", { choice: 0 });
  assert.deepEqual(numbers((await catalog(peer))[1]), [1, 1, 1]);
  await call(peer, target, "DELETE", undefined, 403);
  await call(owner, target, "DELETE");
  await call(owner, target, "DELETE");
  assert.deepEqual((await catalog(peer)).map((item) => item.id), [community.id]);
  const proposal = await call(owner, space + "/transfer", "POST", { password, recipient: peer.user.id }, 201);
  await call(peer, space + "/transfer/" + proposal.id, "PUT", { password, accept: true });
  assert.equal(db.prepare("SELECT count(*) n FROM space_extensions").get().n, 0);
  assert.deepEqual(await catalog(owner), []);
  await call(owner, target, "PUT", proof, 403);
});
