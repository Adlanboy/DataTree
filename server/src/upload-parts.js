import express from "express";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { checkName } from "./upload-safety.js";

const MiB = 1024 ** 2;
const idle = 60 * 60 * 1000;
const route = "/api/upload-parts/:key";
const parseBlock = express.raw({type: "application/octet-stream", limit: MiB, inflate: false});

// A staging area belongs to one API process. Only completed, verified files go
// through the regular upload transaction, event dispatcher and backup inventory.
export function installUploadParts(app, {
  auth, valid, getUser, db, uploadDir, checkCapacity, knownUpload, publish, invalid, text,
}) {
  const staging = path.join(uploadDir, ".incoming");
  const sessions = new Map();
  const sessionId = req => req.user.id + ":" + req.params.key;
  const remove = entry => {
    sessions.delete(entry.id);
    fs.rmSync(entry.path, {force:true});
  };
  function sweep() {
    const cutoff = Date.now() - idle;
    for (const entry of sessions.values()) {
      if (!entry.busy && (entry.updated < cutoff || !getUser(entry.user))) remove(entry);
    }
    // Recover space left by an interrupted API instance without touching active parts.
    if (!fs.existsSync(staging)) return;
    const current = new Set(Array.from(sessions.values(), s => s.path));
    for (const name of fs.readdirSync(staging)) {
      if (!/^[a-f0-9-]{36}\.part$/.test(name)) continue;
      const file = path.join(staging, name);
      if (!current.has(file) && fs.statSync(file, {throwIfNoEntry:false})?.mtimeMs < cutoff)
        fs.rmSync(file, {force:true});
    }
  }
  function clean() {
    try { sweep(); }
    catch { console.error("Não foi possível limpar envios incompletos."); }
  }
  clean();
  const timer = setInterval(() => db.open ? clean() : clearInterval(timer), 60000);
  timer.unref();

  const conflict = res => res.status(409).json({error:"Envio em andamento ou posição desatualizada. Tente novamente."});
  app.post(route, auth, (req,res) => {
    const key = req.params.key;
    const user = req.user.id;
    if (!/^[a-f0-9]{32}$/.test(key)) throw invalid("Identificador de envio inválido.");
    const {name, type, size} = req.body || {};
    checkName(text(name, "Nome do arquivo", 255, {required:true}));
    if (!Number.isSafeInteger(size) || size <= 0 || size > 50 * MiB ||
        typeof type !== "string" || !/^[\w.+-]{1,64}\/[\w.+-]{1,128}$/.test(type))
      throw invalid("Formato ou tamanho inválido.");
    const id = sessionId(req);
    let entry = sessions.get(id);
    if (entry?.busy) return conflict(res);
    if (knownUpload.get(user, key)) {
      if (entry) remove(entry);
      return res.json({done:true});
    }
    if (entry && entry.updated < Date.now() - idle) { remove(entry); entry = null; }
    if (entry) {
      if (entry.size !== size || entry.name !== name || entry.type !== type) return conflict(res);
      entry.updated = Date.now();
      return res.json({offset:entry.offset});
    }
    const queued = Array.from(sessions.values());
    const mine = queued.filter(e => e.user === user);
    const reserved = entries => entries.reduce((sum,e) => sum + e.size, 0);
    checkCapacity(user, reserved(mine) + size);
    if (mine.length >= 10 || queued.length >= 64 || reserved(queued) + size > 512 * MiB)
      return res.status(429).json({error:"Muitos envios pendentes. Conclua ou retire os anteriores."});
    fs.mkdirSync(staging, {recursive:true, mode:0o700});
    const file = path.join(staging, randomUUID() + ".part");
    fs.writeFileSync(file, "", {flag:"wx", mode:0o600});
    sessions.set(id, {id, user, name, type, size, path:file, updated:Date.now(), offset:0, busy:false});
    res.status(201).json({offset:0});
  });

  // Lock before receiving bytes. A repeated or racing PUT may never append twice.
  function active(req,res,next) {
    const entry = sessions.get(sessionId(req));
    if (!entry || entry.updated < Date.now() - idle) return res.status(404).json({error:"Envio expirado. Tente novamente."});
    if (entry.busy) return conflict(res);
    req.part = entry;
    next();
  }
  app.put(route + "/:offset", auth, active, async (req,res) => {
    const entry = req.part;
    if (String(entry.offset) !== req.params.offset || entry.offset >= entry.size) return conflict(res);
    if (!req.is("application/octet-stream") || req.get("Content-Encoding"))
      throw invalid("Envie uma parte binária sem compressão.");
    entry.busy = true;
    try {
      await new Promise((resolve, reject) => parseBlock(req,res,error => error ? reject(error) : resolve()));
      if (!valid(req.user)) return res.sendStatus(401);
      if (!Buffer.isBuffer(req.body) || req.body.length !== Math.min(MiB, entry.size - entry.offset))
        throw invalid("Tamanho de parte incorreto.");
      try {
        await fs.promises.appendFile(entry.path, req.body, {flag:"a"});
      } catch (error) {
        remove(entry); // A short write would make the next offset ambiguous.
        throw error;
      }
      entry.offset += req.body.length;
      entry.updated = Date.now();
      res.json({offset:entry.offset});
    } finally { entry.busy = false; }
  });

  app.delete(route, auth, active, (req,res) => {
    remove(req.part);
    res.sendStatus(204);
  });
  app.post("/api/files/upload/:key/finish", auth, active, async (req,res) => {
    const entry = req.part;
    if (entry.offset !== entry.size || fs.statSync(entry.path).size !== entry.size) return conflict(res);
    const filename = randomUUID();
    const target = path.join(uploadDir, filename);
    entry.busy = true;
    try {
      fs.renameSync(entry.path, target);
      req.file = {filename, path:target, originalname:entry.name, mimetype:entry.type};
      await publish(req,res,req.params.key);
    } finally {
      entry.busy = false;
      if (req.file) sessions.delete(entry.id);
    }
  });
}
