import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { vault } from "./security/vault.js";
import { backupFormat, verifyBackup } from "./pilot-backup-integrity.js";

const format = "datatree-pilot-v3";
const marker = "backup.json";
const maxManifest = 32 * 1024 * 1024;
const invalid = "Cópia cifrada inválida ou chave de backup incorreta.";

export function backupKey() {
  const raw = process.env.PILOT_BACKUP_KEY;
  if (raw === undefined && !process.env.PILOT_BACKUP_REQUIRE_ENCRYPTION) return null;
  if (!raw || !/^[\da-f]{64}$/i.test(raw) || [process.env.JWT_SECRET, process.env.FIELD_SECRET, process.env.NEXT_FIELD_SECRET]
    .some(value => value?.toLowerCase() === raw.toLowerCase())) {
    throw new Error("PILOT_BACKUP_KEY exige 32 bytes aleatórios em hexadecimal e independentes das demais chaves.");
  }
  return hkdfSync("sha256", Buffer.from(raw, "hex"), "datatree", format, 32);
}

function parts(name) {
  const result = name.split("/");
  if (result.length < 2 || !["data", "uploads"].includes(result[0]) ||
      result.some(item => !item || item === "." || item === ".." || /[\\:\0]/.test(item))) {
    throw new Error("Nome inválido no backup.");
  }
  return result;
}

// No plaintext staging, including the SQLite file and the names of uploaded files.
// AES-GCM tags and the original SHA-256 inventory live in the sealed manifest.
export async function encryptSnapshot(storage, omitted, destination, key) {
  const files = [];
  async function visit(directory, prefix) {
    for (const entry of (await readdir(directory)).sort()) {
      const source = path.join(directory, entry);
      if (omitted.has(source)) continue;
      const info = await lstat(source);
      const name = prefix + "/" + entry;
      parts(name);
      if (info.isDirectory()) {
        await visit(source, name);
        continue;
      }
      if (!info.isFile()) throw new Error("Tipo de arquivo não suportado na cópia.");
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(name));
      const hash = createHash("sha256");
      const input = createReadStream(source);
      input.on("data", chunk => hash.update(chunk));
      await pipeline(input, cipher, createWriteStream(path.join(destination, files.length + ".bin"),
        { flags: "wx", mode: 0o600 }));
      files.push([name, hash.digest("hex"), iv.toString("hex"), cipher.getAuthTag().toString("hex")]);
    }
  }
  for (const group of ["data", "uploads"]) await visit(storage[group], group);
  const sealed = vault(key).seal(JSON.stringify({ createdAt: new Date().toISOString(), files }), format);
  const body = JSON.stringify({ format, sealed });
  if (body.length > maxManifest) throw new Error("Inventário da cópia excedeu o limite.");
  const file = path.join(destination, marker);
  await writeFile(file + ".tmp", body, { flag: "wx", mode: 0o600 });
  await rename(file + ".tmp", file);
  await verifySnapshot(destination, key);
}

// Authentication first, without materializing data. Restore repeats authentication
// during extraction to a fresh private directory before SQLite is allowed to open.
async function readEncrypted(root, key, destination) {
  const file = path.join(root, marker);
  const info = await lstat(file);
  if (!info.isFile() || info.size > maxManifest) throw new Error(invalid);
  const header = JSON.parse(await readFile(file, "utf8"));
  if (header.format !== format) throw new Error(invalid);
  const { files, createdAt } = JSON.parse(vault(key).open(header.sealed, format));
  if (!files.some(([name]) => name === "data/datatree.sqlite") ||
      (await readdir(root)).length !== files.length + 1) throw new Error(invalid);
  if (destination) {
    for (const group of ["data", "uploads"]) await mkdir(path.join(destination, group), { mode: 0o700 });
  }
  for (const [index, [name, digest, iv, tag]] of files.entries()) {
    const relative = parts(name);
    const source = path.join(root, index + ".bin");
    if (!(await lstat(source)).isFile()) throw new Error(invalid);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "hex"), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(Buffer.from(tag, "hex"));
    const hash = createHash("sha256");
    decipher.on("data", chunk => hash.update(chunk));
    const target = destination && path.join(destination, ...relative);
    if (target) await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await pipeline(createReadStream(source), decipher, target
      ? createWriteStream(target, { flags: "wx", mode: 0o600 })
      : new Writable({ write(chunk, encoding, done) { done(); } }));
    if (hash.digest("hex") !== digest) throw new Error(invalid);
  }
  if (destination) {
    const manifest = { format: backupFormat, createdAt, files: files.map(row => row.slice(0, 2)) };
    await writeFile(path.join(destination, marker), JSON.stringify(manifest), { flag: "wx", mode: 0o600 });
  }
  return files.length;
}

export async function verifySnapshot(root, key = backupKey(), destination) {
  if (!key) return verifyBackup(root);
  try {
    return await readEncrypted(root, key, destination);
  } catch {
    throw new Error(invalid);
  }
}
