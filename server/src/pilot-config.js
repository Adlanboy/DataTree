import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../../", import.meta.url));
const pilot = path.join(project, ".pilot");
const lockName = ".pilot-lock";
const contains = (parent, target) => {
  const relative = path.relative(parent, target);
  return !relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
};

export function pilotStorage({ create = false } = {}) {
  const data = fs.realpathSync(resolveDirectory("PILOT_DATA_DIR", "data", create));
  const uploads = fs.realpathSync(resolveDirectory("PILOT_UPLOAD_DIR", "uploads", create));
  if (contains(data, uploads) || contains(uploads, data)) {
    throw new Error("Os diretórios de dados e uploads precisam ser separados.");
  }
  return { data, uploads };
}

function resolveDirectory(key, name, create) {
  const directory = path.resolve(process.env[key] || path.join(pilot, name));
  if (create) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

export function lockStorage(data) {
  const lock = path.join(data, lockName);
  try {
    fs.writeFileSync(lock, String(process.pid) + "\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("Diretório ocupado pelo piloto ou por outra operação. Pare o piloto antes de continuar.");
    throw error;
  }
  return { lock, release: () => fs.rmSync(lock, { force: true }) };
}

export function resolveBackup(target, { data, uploads }) {
  if (!target) throw new Error("Informe um diretório novo para guardar o backup.");
  const requested = path.resolve(target);
  const destination = path.join(fs.realpathSync(path.dirname(requested)), path.basename(requested));
  if ([fs.realpathSync(project), data, uploads].some((source) => contains(source, destination))) {
    throw new Error("Escolha um destino fora do repositório e dos diretórios do piloto.");
  }
  return destination;
}
