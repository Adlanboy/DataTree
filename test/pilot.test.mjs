import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

async function launch(t, directory, inviteOnly = false, fieldKey = "", backupRoot = "", backupKey) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("../server/src/pilot.js", import.meta.url))], {
    env: {
      ...process.env, PORT: "0", PILOT_HOST: "127.0.0.1", JWT_SECRET: "", FIELD_SECRET:fieldKey, PILOT_BACKUP_DIR:backupRoot,
      PILOT_BACKUP_KEY:backupKey, PILOT_BACKUP_REQUIRE_ENCRYPTION:backupKey ? "1" : undefined,
      PILOT_INVITE_ONLY: inviteOnly ? "1" : "0",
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
    const offline = await fetch(pilot.base + "/offline.html");
    assert.equal(offline.status, 200);
    const fallback = await offline.text();
    assert.match(fallback, /id="retry-offline" href="\/"/);
    assert.match(fallback,/src="\/offline-retry\.js"/);
    const retryScript = await (await fetch(pilot.base + "/offline-retry.js")).text();
    assert.ok(retryScript);
    let retryHref, onRetry, reloaded = 0, prevented = 0;
    runInNewContext(retryScript, {
      location: { pathname: "/", search: "?post=link-original", hash: "#ponto", reload: () => { reloaded++; } },
      document: { getElementById: () => ({
        setAttribute: (name, value) => { assert.equal(name, "href"); retryHref = value; },
        addEventListener: (name, handler) => { assert.equal(name, "click"); onRetry = handler; },
      }) },
    });
    assert.equal(retryHref, "/?post=link-original#ponto");
    onRetry({ button: 0, ctrlKey: true, preventDefault: () => { prevented++; } });
    assert.equal(reloaded, 0);
    onRetry({ button: 0, preventDefault: () => { prevented++; } });
    assert.equal(reloaded, 1);
    assert.equal(prevented, 1);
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
    const draft=await fetch(pilot.base+"/api/me/post-draft",{
      method:"PUT",headers:{...auth,"Content-Type":"application/json"},
      body:JSON.stringify({content:"Ideia protegida",revision:null})
    });
    assert.equal(draft.status,200);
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
    assert.equal(JSON.parse(await fs.readFile(path.join(backupDir, "backup.json"), "utf8")).format, "datatree-pilot-v2");
    assert.equal(backup().status, 1, "não sobrescreve o backup existente");
    const restored = path.join(directory, "restored");
    const fieldKey=randomBytes(32).toString("hex");
    const recovery = spawnSync(process.execPath, [
      fileURLToPath(new URL("../server/src/restore-pilot.js", import.meta.url)), backupDir, restored, "--rotate-fields",
    ], {encoding:"utf8",env:{...process.env,JWT_SECRET:"",FIELD_SECRET:"",NEXT_FIELD_SECRET:fieldKey}});
    assert.equal(recovery.status, 0, recovery.stderr);
    assert.equal(verifyPilotBackup(backupDir).status, 0);
    assert.equal(await fs.readFile(path.join(restored, "source-manifest.json"), "utf8"),
      await fs.readFile(path.join(backupDir, "backup.json"), "utf8"));

    const verified = verifyPilotBackup(restored);
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /Integridade confirmada/);

    pilot = await launch(t, restored, false, fieldKey);
    const loggedIn = await json(pilot.base, "/api/auth/login", credentials);
    assert.equal(loggedIn.status, 200);
    const feedWith = bearer => fetch(pilot.base + "/api/feed", { headers: { Authorization: `Bearer ${bearer}` } });
    assert.equal((await feedWith(token)).status, 401);
    const next=(await loggedIn.json()).token;
    assert.equal((await feedWith(next)).status,200);
    const recovered=await fetch(pilot.base+"/api/me/post-draft",{headers:{Authorization:"Bearer "+next}});
    assert.equal((await recovered.json()).draft.content,"Ideia protegida");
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


test("piloto opcional restringe cadastro, recusa convite revogado e consome cada código uma única vez", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "datatree-invites-"));
  let pilot;
  try {
    const cli = (...args) => spawnSync(process.execPath,
      [fileURLToPath(new URL("../server/src/invite-pilot.js", import.meta.url)), ...args],
      {
        env: { ...process.env, PILOT_DATA_DIR: path.join(directory, "data"),
          PILOT_UPLOAD_DIR: path.join(directory, "uploads") },
        encoding: "utf8", timeout: 5000,
      });
    function create() {
      const output = cli("create", "--days", "2");
      assert.equal(output.status, 0, output.stderr);
      return {
        id: output.stdout.match(/ID: ([a-f0-9-]+)/)[1],
        code: output.stdout.match(/Código: ([a-zA-Z0-9_-]+)/)[1],
      };
    }
    const revoked = create();
    const active = create();
    assert.equal(cli("revoke", "--id", revoked.id).status, 0);
    const listing = cli("list");
    assert.match(listing.stdout, /revogado/);
    assert.ok(!listing.stdout.includes(active.code));

    pilot = await launch(t, directory, true);
    const { base } = pilot;
    const headers = { "Content-Type": "application/json" };
    const options = await fetch(base + "/api/auth/options");
    assert.deepEqual(await options.json(), { inviteOnly: true });
    assert.equal(options.headers.get("cache-control"), "no-store");
    const submit = (name, inviteCode, password = "temporary-qa-123") => fetch(base + "/api/auth/register", {
      method: "POST", headers, body: JSON.stringify({
        name, username: name, email: `${name}@example.org`, password, inviteCode,
      }),
    });
    assert.equal((await submit("sem-convite")).status, 403);
    assert.equal((await submit("revogado-qa", revoked.code)).status, 403);
    assert.equal((await submit("senha-invalida", active.code, "123")).status, 400);
    // Both requests may finish password hashing before trying to claim the same code.
    const attempts = await Promise.all([submit("convidado-a", active.code), submit("convidado-b", active.code)]);
    assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 403]);
    const winner = (await attempts.find((response) => response.status === 201).json()).user;
    assert.equal((await submit("convite-reutilizado", active.code)).status, 403);
    const login = await fetch(base + "/api/auth/login", {
      method: "POST", headers, body: JSON.stringify({ email: winner.email, password: "temporary-qa-123" }),
    });
    assert.equal(login.status, 200);

    await pilot.stop();
    assert.match(cli("list").stdout, /usado/);
  } finally {
    await pilot?.stop();
    await fs.rm(directory, { recursive: true, force: true });
  }
});


function verifyPilotBackup(directory) {
  return spawnSync(process.execPath,
    [fileURLToPath(new URL("../server/src/verify-backup-pilot.js", import.meta.url)), directory],
    { encoding: "utf8", timeout: 5000 },
  );
}

test("verificador do piloto detecta cópia alterada, incompleta ou antiga sem restaurar nada", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "datatree-backup-integrity-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const data = path.join(root, "data");
  const uploads = path.join(root, "uploads");
  await fs.mkdir(data);
  await fs.mkdir(uploads);
  await fs.writeFile(path.join(data, "datatree.sqlite"), "banco de teste");
  await fs.writeFile(path.join(uploads, "teste.txt"), "original");
  const backup = path.join(root, "backup");
  const saved = spawnSync(process.execPath,
    [fileURLToPath(new URL("../server/src/backup-pilot.js", import.meta.url)), backup],
    { env: { ...process.env, PILOT_DATA_DIR: data, PILOT_UPLOAD_DIR: uploads }, encoding: "utf8", timeout: 5000 },
  );
  assert.equal(saved.status, 0, saved.stderr);
  assert.equal(verifyPilotBackup(backup).status, 0);
  const asset = path.join(backup, "uploads", "teste.txt");
  await fs.writeFile(asset, "alterado");
  const corrupt = verifyPilotBackup(backup);
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /não confere/);
  assert.equal(await fs.readFile(asset, "utf8"), "alterado", "a verificação não reescreve nenhum arquivo");
  await fs.rm(asset);
  assert.equal(verifyPilotBackup(backup).status, 1);
  await fs.writeFile(asset, "original");
  const extra = path.join(backup, "uploads", "extra.txt");
  await fs.writeFile(extra, "extra");
  assert.equal(verifyPilotBackup(backup).status, 1);
  await fs.rm(extra);
  assert.equal(verifyPilotBackup(backup).status, 0);
  const marker = path.join(backup, "backup.json");
  await fs.writeFile(marker, JSON.stringify({ format: "datatree-pilot-v1" }));
  const legacy = verifyPilotBackup(backup);
  assert.equal(legacy.status, 1);
  assert.match(legacy.stderr, /backup antigo/);
  await fs.rm(marker);
  assert.match(verifyPilotBackup(backup).stderr, /Falta o manifesto/);
});


test("piloto recusa pastas do desenvolvimento antes de criar ou alterar dados", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "datatree-pilot-isolation-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const serverDir = fileURLToPath(new URL("../server/", import.meta.url));
  const alias = path.join(root, "atalho");
  await fs.symlink(serverDir, alias, "junction");
  const rejected = [
    [path.join(serverDir, "data", path.basename(root)), path.join(root, "uploads")],
    [path.join(root, "data"), path.join(alias, "uploads", path.basename(root))],
    [serverDir, path.join(root, "uploads")],
  ];
  for (const [data, uploads] of rejected) {
    const child = spawnSync(process.execPath,
      [fileURLToPath(new URL("../server/src/pilot.js", import.meta.url))],
      { env: { ...process.env, PORT: "0", PILOT_INVITE_ONLY: "0", PILOT_DATA_DIR: data, PILOT_UPLOAD_DIR: uploads },
        encoding: "utf8", timeout: 5000 },
    );
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, /pastas exclusivas do piloto/);
    assert.doesNotMatch(child.stdout, /DataTree piloto:/);
  }
  assert.deepEqual(await fs.readdir(root), ["atalho"], "não cria nenhuma pasta se a configuração for inválida");
  for (const area of ["data", "uploads"]) {
    await assert.rejects(fs.stat(path.join(serverDir, area, path.basename(root))), { code: "ENOENT" });
  }
});

test("piloto cria cópia automática verificável antes de migrar e não duplica nem sobrescreve",async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"dt-auto-"));
  const destination=path.join(root,"backups");
  await fs.mkdir(destination,{mode:0o700});
  const start=()=>launch(t,root,false,"",destination);
  let server;
  try {
    server=await start();
    assert.deepEqual(await fs.readdir(destination),[]);
    await server.stop();
    for(const name of [".chat-once",".incoming"]){
      const dir=path.join(root,"uploads",name);
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(path.join(dir,"private"),"fixture");
    }
    server=await start();
    const list=await fs.readdir(destination);
    assert.equal(list.length,1);
    const archive=path.join(destination,list[0]);
    assert.equal(verifyPilotBackup(archive).status,0);
    assert.ok(!(await fs.readdir(path.join(archive,"data"))).includes(".pilot-lock"));
    assert.deepEqual(await fs.readdir(path.join(archive,"uploads")),[]);
    await server.stop();
    server=await start();
    assert.deepEqual(await fs.readdir(destination),list);
    await server.stop();
    await fs.writeFile(path.join(archive,"data","extra"),"invalid");
    server=await start();
    const archives=await fs.readdir(destination);
    assert.equal(archives.length,2);
    assert.equal(verifyPilotBackup(archive).status,1);
    assert.equal(verifyPilotBackup(path.join(destination,archives.find(item=>item!==list[0]))).status,0);
    await server.stop();
    await assert.rejects(launch(t,root,false,"",path.join(root,"uploads")),/fora do repositório/);
  } finally {
    await server?.stop();
    await fs.rm(root,{recursive:true,force:true});
  }
});

test("cópia automática cifrada autentica banco, inventário e uploads antes de restaurar", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "dt-sealed-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const backups = path.join(root, "snapshots");
  await fs.mkdir(backups);
  const key = randomBytes(32).toString("hex");
  const next = randomBytes(32).toString("hex");
  const start = () => launch(t, root, false, "", backups, key);
  const command = (script, args, secret = key, env = {}) => spawnSync(process.execPath, [
    fileURLToPath(new URL("../server/src/" + script + ".js", import.meta.url)), ...args,
  ], { env: { ...process.env, PILOT_DATA_DIR: path.join(root, "data"), PILOT_UPLOAD_DIR: path.join(root, "uploads"),
    JWT_SECRET: "", FIELD_SECRET: "", PILOT_BACKUP_KEY: secret, PILOT_BACKUP_REQUIRE_ENCRYPTION: "1", ...env },
    encoding: "utf8", timeout: 10000 });
  const pilot = await start();
  const credentials = { name: "Conta sintética", username: "protegida", email: "backup@example.org",
    password: randomBytes(32).toString("hex") };
  const post = (server, action) => fetch(server.base + "/api/auth/" + action, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(credentials),
  });
  assert.equal((await post(pilot, "register")).status, 201);
  await pilot.stop();
  const original = randomBytes(1024 * 1024 + 5);
  const dir = path.join(root, "uploads", "pasta");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "relatório.bin"), original);
  await fs.writeFile(path.join(dir, "vazio"), "");
  await fs.mkdir(path.join(root, "uploads", ".chat-once"), { recursive: true });
  await fs.writeFile(path.join(root, "uploads", ".chat-once", "descartar"), original);
  const unsafe = path.join(root, "unsafe");
  for (const secret of ["", "fraca", next, undefined]) {
    const result = command("backup-pilot", [unsafe], secret, { PILOT_BACKUP_KEY: secret, FIELD_SECRET: next });
    assert.equal(result.status, 1, result.stderr);
    await assert.rejects(fs.stat(unsafe), { code: "ENOENT" });
  }
  await (await start()).stop();
  await (await start()).stop();
  const entries = await fs.readdir(backups);
  assert.equal(entries.length, 1);
  const archive = path.join(backups, entries[0]);
  const verify = () => command("verify-backup-pilot", [archive]);
  assert.equal(verify().status, 0);
  const listing = await fs.readdir(archive);
  for (const filename of listing) {
    assert.match(filename, /^(backup\.json|\d+\.bin)$/);
    const bytes = await fs.readFile(path.join(archive, filename));
    for (const value of ["SQLite format 3", credentials.email, "relatório", original.subarray(0, 64), key])
      assert.ok(!bytes.includes(value));
  }
  const restored = path.join(root, "recovered");
  const restore = secret => command("restore-pilot", [archive, restored, "--rotate-fields"], secret,
    { NEXT_FIELD_SECRET: next });
  assert.equal(restore(randomBytes(32).toString("hex")).status, 1);
  assert.equal(verifyPilotBackup(archive).status, 1);
  for (const filename of ["0.bin", "backup.json"]) {
    const location = path.join(archive, filename);
    const bytes = await fs.readFile(location);
    const broken = Buffer.from(bytes);
    broken[Math.floor(broken.length / 2)] ^= 1;
    await fs.writeFile(location, broken);
    assert.equal(restore(key).status, 1);
    await assert.rejects(fs.stat(restored), { code: "ENOENT" });
    await fs.writeFile(location, bytes);
  }
  const result = restore(key);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(verifyPilotBackup(restored).status, 0);
  assert.deepEqual(await fs.readFile(path.join(restored, "uploads", "pasta", "relatório.bin")), original);
  assert.deepEqual(await fs.readdir(path.join(restored, "uploads")), ["pasta"]);
  const recovered = await launch(t, restored, false, next);
  assert.equal((await post(recovered, "login")).status, 200);
  await recovered.stop();
});
