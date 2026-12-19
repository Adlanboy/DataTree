import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { snapshotBeforeStartup } from "./pilot-snapshot.js";
import { lockStorage, pilotStorage } from "./pilot-config.js";

const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("Build do DataTree não encontrado. Execute npm run build na raiz primeiro.");
  process.exit(1);
}

const inviteMode = process.env.PILOT_INVITE_ONLY ?? "0";
if (!["0", "1"].includes(inviteMode)) {
  console.error("Use PILOT_INVITE_ONLY=1 para exigir convite ou 0 para permitir cadastro aberto.");
  process.exit(1);
}

let lock;
try {
  // The pilot must not fall back to the development database or demo accounts.
  const { data, uploads } = pilotStorage({ create: true });
  lock = lockStorage(data);
  if (await snapshotBeforeStartup({data,uploads},lock,process.env.PILOT_BACKUP_DIR))
    console.log("Cópia automática do piloto verificada antes da inicialização.");
  // Media and notification subprocesses do not need the backup key.
  delete process.env.PILOT_BACKUP_KEY;
  process.env.DATA_DIR = data;
  process.env.UPLOAD_DIR = uploads;
  process.env.DATATREE_USE_LOCAL_ENV = "false";
  process.env.DATATREE_INVITE_ONLY = inviteMode;
  process.env.SEED_DEMO = "false";
  process.env.NODE_ENV = "production";

  const { app: api, db, bindLive, closeEvents } = await import("./server.js");
  const app = express();
  app.disable("x-powered-by");
  // Keep unknown API routes in the API, not the static frontend.
  app.use(api);
  app.use(express.static(dist, {
    setHeaders(res, file) {
      res.setHeader("Cache-Control", path.dirname(file) === path.join(dist, "assets")
        ? "public, max-age=31536000, immutable"
        : "no-cache");
    },
  }));

  const server = app.listen(Number(process.env.PORT || 3001), process.env.PILOT_HOST || "127.0.0.1");
  bindLive(server);
  server.once("listening", () => {
    const address = server.address();
    const host = address.family === "IPv6" ? `[${address.address}]` : address.address;
    console.log(`DataTree piloto: http://${host}:${address.port}`);
  });
  function releaseStorage() {
    try { db.close(); } finally { lock.release(); }
  }
  server.once("error", (error) => {
    releaseStorage();
    console.error(error.message);
    process.exitCode = 1;
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    closeEvents();
    server.close(() => {
      releaseStorage();
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  if (process.connected) process.once("disconnect", shutdown);
} catch (error) {
  lock?.release();
  console.error(error.message);
  process.exitCode = 1;
}
