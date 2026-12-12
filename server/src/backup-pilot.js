import fs from "node:fs";
import path from "node:path";
import { lockStorage, pilotStorage, resolveBackup } from "./pilot-config.js";

try {
  const storage = pilotStorage();
  const destination = resolveBackup(process.argv[2], storage);
  const lock = lockStorage(storage.data);
  try {
    if (!fs.statSync(path.join(storage.data, "datatree.sqlite")).isFile()) {
      throw new Error("O diretório não contém um banco do DataTree.");
    }
    fs.mkdirSync(destination, { mode: 0o700 });
    fs.cpSync(storage.data, path.join(destination, "data"), {
      recursive: true,
      filter: (source) => source !== lock.lock,
    });
    fs.cpSync(storage.uploads, path.join(destination, "uploads"), { recursive: true, filter: file => file !== path.join(storage.uploads, ".chat-once") });
    fs.writeFileSync(path.join(destination, "backup.json"), JSON.stringify({
      format: "datatree-pilot-v1",
      createdAt: new Date().toISOString(),
    }, null, 2) + "\n", { mode: 0o600 });
    console.log(`Backup concluído: ${destination}`);
  } finally {
    lock.release();
  }
} catch (error) {
  console.error(`Backup não concluído: ${error.message}`);
  process.exitCode = 1;
}
