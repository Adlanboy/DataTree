import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";

export const backupFormat = "datatree-pilot-v2";

export async function backupInventory(root) {
  const files = [];
  async function visit(directory, parts) {
    for (const name of (await readdir(directory)).sort()) {
      const location = path.join(directory, name);
      const next = [...parts, name];
      const stat = await lstat(location);
      if (stat.isDirectory()) {
        await visit(location, next);
      } else if (stat.isFile()) {
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(location)) hash.update(chunk);
        files.push([next.join("/"), hash.digest("hex")]);
      } else {
        throw new Error("O backup contém um link simbólico ou outro tipo de arquivo não suportado.");
      }
    }
  }
  for (const group of ["data", "uploads"]) {
    const directory = path.join(root, group);
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error("As pastas data e uploads precisam ser diretórios do backup.");
    }
    await visit(directory, [group]);
  }
  if (!files.some(([name]) => name === "data/datatree.sqlite")) {
    throw new Error("O backup não contém o banco do DataTree.");
  }
  return files;
}

export async function verifyBackup(root) {
  const marker = path.join(root, "backup.json");
  if (!(await lstat(marker)).isFile()) throw new Error("O manifesto do backup precisa ser um arquivo normal.");
  const manifest = JSON.parse(await readFile(marker, "utf8"));
  if (manifest?.format === "datatree-pilot-v3") throw new Error("Esta cópia exige PILOT_BACKUP_KEY.");
  if (manifest?.format === "datatree-pilot-v1") {
    throw new Error("Este backup antigo não tem somas de verificação. Teste a restauração em uma cópia separada.");
  }
  if (manifest?.format !== backupFormat || !Array.isArray(manifest.files)) {
    throw new Error("O manifesto do backup está incompleto ou tem um formato desconhecido.");
  }
  const actual = await backupInventory(root);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files)) {
    throw new Error("O conteúdo não confere: há arquivos modificados, ausentes ou extras.");
  }
  return actual.length;
}
