import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

async function launch(t, directory) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("../server/src/pilot.js", import.meta.url))], {
    env: {
      ...process.env, PORT: "0", PILOT_HOST: "127.0.0.1", JWT_SECRET: "",
      PILOT_DATA_DIR: path.join(directory, "data"),
      PILOT_UPLOAD_DIR: path.join(directory, "uploads"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
  t.after(stop);
  const base = await new Promise((resolve, reject) => {
    let stdout = "";
    const timer = setTimeout(() => reject(new Error(`Piloto não iniciou: ${stderr}`)), 8000);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
      const match = stdout.match(/DataTree piloto: (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    closed.then(([code]) => {
      clearTimeout(timer);
      reject(new Error(`Piloto encerrou antes de iniciar (${code}): ${stderr}`));
    }, (error) => { clearTimeout(timer); reject(error); });
  });
  return { base, stop };
}

test("piloto serve o build e a API no mesmo endereço, sem contas demo e com dados persistentes", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "datatree-pilot-"));
  let pilot;
  try {
    pilot = await launch(t, directory);
    const json = (base, url, body) => fetch(base + url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });

    const page = await fetch(pilot.base + "/?post=example");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.equal(page.headers.get("cache-control"), "no-cache");
    const html = await page.text();
    const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    assert.ok(script, "HTML precisa apontar para o JS do build");
    const bundle = await fetch(pilot.base + script);
    assert.equal(bundle.status, 200);
    assert.match(bundle.headers.get("cache-control"), /immutable/);
    await bundle.arrayBuffer();

    assert.equal((await fetch(pilot.base + "/api/health")).status, 200);
    const missing = await fetch(pilot.base + "/api/not-a-route");
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get("content-type"), /application\/json/);
    assert.equal((await fetch(pilot.base + "/assets/bundle-inexistente.js")).status, 404);

    const demo = await json(pilot.base, "/api/auth/login", { email: "ana@datatree.local", password: "123456" });
    assert.equal(demo.status, 401);
    const credentials = { email: "piloto@example.com", password: "pilot-test-123" };
    const registered = await json(pilot.base, "/api/auth/register", { ...credentials, name: "Piloto", username: "piloto" });
    assert.equal(registered.status, 201);
    const { token } = await registered.json();
    const auth = { Authorization: `Bearer ${token}` };
    async function upload(visibility) {
      const form = new FormData();
      form.set("file", new Blob([visibility], { type: "text/plain" }), "teste.txt");
      form.set("visibility", visibility);
      const response = await fetch(pilot.base + "/api/files/upload", { method: "POST", headers: auth, body: form });
      assert.equal(response.status, 201);
      return response.json();
    }
    const shared = await upload("public");
    const privateFile = await upload("private");
    await pilot.stop();

    pilot = await launch(t, directory);
    const loggedIn = await json(pilot.base, "/api/auth/login", credentials);
    assert.equal(loggedIn.status, 200);
    const feed = await fetch(pilot.base + "/api/feed", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(feed.status, 200);
    const second = await json(pilot.base, "/api/auth/register", {
      email: "visitante@example.com", password: "pilot-visit-123", name: "Visitante", username: "visitante",
    });
    assert.equal(second.status, 201);
    const visitor = { Authorization: `Bearer ${(await second.json()).token}` };
    const download = await fetch(pilot.base + shared.downloadUrl, { headers: visitor });
    assert.equal(download.status, 200);
    assert.equal(await download.text(), "public");
    const blocked = await fetch(pilot.base + privateFile.downloadUrl, { headers: visitor });
    assert.equal(blocked.status, 403);
  } finally {
    await pilot?.stop();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
