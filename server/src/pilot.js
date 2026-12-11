import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("Build do DataTree não encontrado. Execute npm run build na raiz primeiro.");
  process.exit(1);
}

// The pilot must not fall back to the development database or demo accounts.
const pilotDir = fileURLToPath(new URL("../../.pilot/", import.meta.url));
process.env.DATA_DIR = path.resolve(process.env.PILOT_DATA_DIR || path.join(pilotDir, "data"));
process.env.UPLOAD_DIR = path.resolve(process.env.PILOT_UPLOAD_DIR || path.join(pilotDir, "uploads"));
process.env.DATATREE_USE_LOCAL_ENV = "false";
process.env.SEED_DEMO = "false";
process.env.NODE_ENV = "production";

const { app: api, db } = await import("./server.js");
const app = express();
app.disable("x-powered-by");
// Keep API errors and unknown API routes in the API, not the static frontend.
app.use(api);
app.use(express.static(dist, { setHeaders(res, file) {
  res.setHeader("Cache-Control", path.dirname(file) === path.join(dist, "assets")
    ? "public, max-age=31536000, immutable"
    : "no-cache");
} }));
const server = app.listen(Number(process.env.PORT || 3001), process.env.PILOT_HOST || "127.0.0.1", () => {
  const address = server.address();
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;
  console.log(`DataTree piloto: http://${host}:${address.port}`);
});
const shutdown = () => server.close(() => db.close());
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
