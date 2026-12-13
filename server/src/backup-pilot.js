import fs from "node:fs";
import path from "node:path";
import { backupFormat, backupInventory } from "./pilot-backup-integrity.js";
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
    fs.cpSync(storage.uploads, path.join(destination, "uploads"), { recursive: true, filter: file => ![".chat-once", ".incoming"].some(dir => file === path.join(storage.uploads,dir)) });
    const files = await backupInventory(destination);
    const marker = path.join(destination, "backup.json.tmp");
    fs.writeFileSync(marker, JSON.stringify({
      format: backupFormat,
      createdAt: new Date().toISOString(),
      files,
    }, null, 2) + "\n", { mode: 0o600 });
    fs.renameSync(marker, path.join(destination, "backup.json"));
    console.log(`Backup concluído: ${destination}`);
  } finally {
    lock.release();
  }
} catch (error) {
  console.error(`Backup não concluído: ${error.message}`);
  process.exitCode = 1;
}
