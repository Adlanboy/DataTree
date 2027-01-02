// Encrypted copies use a separate, user-entered passphrase. The server's JWT,
// password and session state are never available to the offline reader.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const limit = 10 * 1024 ** 2;
const index = "copies";

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("datatree-device-files-v1", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(index, { keyPath: "id" });
      request.result.createObjectStore("parameters").put(crypto.getRandomValues(new Uint8Array(32)), "salt");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function transaction(store, mode, action) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      tx.onabort = () => reject(new Error("Não foi possível acessar o armazenamento offline."));
      const result = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(result.result);
    });
  } finally { db.close(); }
}

export async function unlockKey(username, passphrase, salt) {
  if (!username.trim() || passphrase.length < 12) throw new Error("Informe seu usuário e uma frase de pelo menos 12 caracteres.");
  const input = encoder.encode(JSON.stringify([username.trim().toLowerCase(), passphrase]));
  const material = await crypto.subtle.importKey("raw",input,"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt,
  },material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}

async function keyFor(username, passphrase) {
  const salt = await transaction("parameters","readonly",(s) => s.get("salt"));
  return unlockKey(username, passphrase, salt);
}

export async function encryptBytes(key, bytes, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name:"AES-GCM",iv,additionalData:encoder.encode(id) },key,bytes);
  return {iv, encrypted};
}
export async function decryptBytes(key, {iv, encrypted}, id) {
  return crypto.subtle.decrypt({ name:"AES-GCM",iv,additionalData:encoder.encode(id) },key,encrypted);
}

export async function saveOffline(username, passphrase, file, bytes) {
  if (bytes.byteLength > limit || bytes.byteLength !== file.size) throw new Error("A cópia deve ter até 10 MB e estar completa.");
  const key = await keyFor(username,passphrase);
  const id = crypto.randomUUID();
  const info = await encryptBytes(key,encoder.encode(JSON.stringify({ name:file.name, saved:Date.now() })),id + ":name");
  const content = await encryptBytes(key,bytes,id + ":file");
  await transaction(index,"readwrite",(s) => s.add({id,info,content}));
}

export async function readOffline(username, passphrase) {
  const key = await keyFor(username,passphrase);
  const ids = await transaction(index,"readonly",(s) => s.getAllKeys());
  const files = [];
  for (const id of ids) {
    // Read one record at a time. Never retain all file contents in memory.
    const row = await transaction(index,"readonly",(s) => s.get(id));
    try {
      const metadata = JSON.parse(decoder.decode(await decryptBytes(key,row.info,id + ":name")));
      files.push({
        ...metadata,
        async download() {
          const current = await transaction(index,"readonly",(s) => s.get(id));
          const data = await decryptBytes(key,current.content,id + ":file");
          const url = URL.createObjectURL(new Blob([data], {type:"application/octet-stream"}));
          const link = document.createElement("a");
          link.href = url;
          link.download = metadata.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url),10000);
        },
        remove: () => transaction(index,"readwrite",(s) => s.delete(id)),
      });
    } catch { /* The entry is not readable with this key. */ }
  }
  return files;
}
