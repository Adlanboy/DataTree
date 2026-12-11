import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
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
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const closed = once(child, "exit");
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  async function stop() {
    if (child.connected) child.disconnect();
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

test("piloto serve a aplicação, protege arquivos privados e restaura um backup", async (t) => {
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
    const manifest = await (await fetch(pilot.base + "/manifest.webmanifest")).json();
    assert.equal(manifest.display, "standalone");
    for (const icon of manifest.icons) {
      const response = await fetch(new URL(icon.src, pilot.base));
      assert.equal(response.status, 200);
      const image = Buffer.from(await response.arrayBuffer());
      const size = Number(icon.sizes.split("x")[0]);
      assert.equal(image.readUInt32BE(16), size);
      assert.equal(image.readUInt32BE(20), size);
    }
    assert.equal((await fetch(pilot.base + "/offline.html")).status, 200);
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
    const backupDir = path.join(directory, "backup");
    const backup = () => spawnSync(process.execPath,
      [fileURLToPath(new URL("../server/src/backup-pilot.js", import.meta.url)), backupDir],
      { env: {
        ...process.env,
        PILOT_DATA_DIR: path.join(directory, "data"), PILOT_UPLOAD_DIR: path.join(directory, "uploads"),
      }, encoding: "utf8", timeout: 5000 },
    );
    const busy = backup();
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, /Diretório ocupado/);
    const stream = await fetch(pilot.base + "/api/events", { headers: auth });
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type"), /text\/event-stream/);
    // A live client must not stop the pilot from closing before a backup.
    await pilot.stop();
    assert.match(await stream.text(), /: ready/);
    const saved = backup();
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(JSON.parse(await fs.readFile(path.join(backupDir, "backup.json"), "utf8")).format, "datatree-pilot-v1");
    assert.equal(backup().status, 1, "não sobrescreve o backup existente");
    const restored = path.join(directory, "restored");
    await fs.cp(backupDir, restored, { recursive: true, errorOnExist: true, force: false });

    pilot = await launch(t, restored);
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
