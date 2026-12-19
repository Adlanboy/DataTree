import { verifySnapshot } from "./pilot-encrypted-backup.js";

try {
  const directory = process.argv[2];
  if (!directory) throw new Error("Informe a pasta do backup.");
  const count = await verifySnapshot(directory);
  console.log(`Integridade confirmada: ${count} arquivo(s).`);
} catch (error) {
  const message = error.code === "ENOENT" ? "Falta o manifesto ou parte do backup." : error.message;
  console.error(`Backup não verificado: ${message}`);
  process.exitCode = 1;
}
