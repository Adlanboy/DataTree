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

const overlaps = (first, second) => contains(first, second) || contains(second, first);

// Resolve existing parents before creating a directory, including symlink/junction aliases.
function physicalPath(directory) {
  try {
    return fs.realpathSync(directory);
  } catch (error) {
    const parent = path.dirname(directory);
    if (error.code !== "ENOENT" || parent === directory) throw error;
    return path.join(physicalPath(parent), path.basename(directory));
  }
}

export function pilotStorage({ create = false } = {}) {
  const requested = [
    path.resolve(process.env.PILOT_DATA_DIR || path.join(pilot, "data")),
    path.resolve(process.env.PILOT_UPLOAD_DIR || path.join(pilot, "uploads")),
  ];
  const [data, uploads] = requested.map(physicalPath);
  const development = ["data", "uploads"].map((name) => path.join(project, "server", name));
  const protectedPaths = [...development, ...development.map(physicalPath)];
  if ([...requested, data, uploads].some((directory) => protectedPaths.some((entry) => overlaps(entry, directory)))) {
    throw new Error("Use pastas exclusivas do piloto, separadas de server/data e server/uploads do desenvolvimento.");
  }
  if (overlaps(data, uploads)) {
    throw new Error("Os diretórios de dados e uploads precisam ser separados.");
  }
  for (const directory of [data, uploads]) {
    if (create) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!fs.statSync(directory).isDirectory()) throw new Error("Dados e uploads do piloto precisam ficar em diretórios.");
  }
  return { data, uploads };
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
