import test from "node:test";
import assert from "node:assert/strict";
import { unlockKey, encryptBytes, decryptBytes } from "../../public/offline-store.js";

test("a cópia offline exige a frase e a conta corretas e detecta troca ou corrupção", async () => {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const pass = crypto.randomUUID();
  const key = await unlockKey("ana",pass,salt);
  const input = new TextEncoder().encode("conteúdo privado");
  const record = await encryptBytes(key,input,"id:file");
  assert.deepEqual(new Uint8Array(await decryptBytes(key,record,"id:file")),input);
  await assert.rejects(decryptBytes(await unlockKey("ana",pass+"!",salt),record,"id:file"));
  await assert.rejects(decryptBytes(await unlockKey("bia",pass,salt),record,"id:file"));
  await assert.rejects(decryptBytes(key,record,"id:name"));
  new Uint8Array(record.encrypted)[0] ^= 1;
  await assert.rejects(decryptBytes(key,record,"id:file"));
});
