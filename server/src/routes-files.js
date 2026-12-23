import { edgeEligibility } from "./edge.js";
import path from "path";
import fs from "fs";
import { installFileShares } from "./file-shares.js";
import { restriction } from "./moderation.js";
import { verifyUpload, checkName } from "./upload-safety.js";
import { installUploadParts } from "./upload-parts.js";
import { installLibrary } from "./library.js";
import { installMedia } from "./media.js";

export function installFileRoutes(app, {
  UPLOAD_DIR, liveEvents, db, invalid, text, bodyText, now, id, getUser,
  canSeeUser, canAccessFile, auth, upload, accounts, vault, serializeFile
}) {
  // ---------- Files ----------
  app.use(["/api/files","/api/library","/api/messages/upload"],(req,res,next) => {
    if (!["GET","HEAD"].includes(req.method)) res.once("finish", () => {
      if (req.user && res.statusCode < 300 && !req.path.endsWith("/stream") && !req.path.endsWith("/progress"))
        liveEvents.signal(req.user.id,"files");
    });
    next();
  });
  const mediaWorker = installMedia(app, { db, auth, canAccessFile, uploadDir: UPLOAD_DIR, invalid, now,
    streamReplica:(req,res,file,current)=>library.streamReplica(req,res,file,()=>current()
      && accounts.valid(req.user) && !restriction(getUser(req.user.id))),
  });
  app.get("/api/files", auth, (req, res) => {
    const rows = db
      .prepare("SELECT * FROM files WHERE owner_id=? ORDER BY created_at DESC")
      .all(req.user.id);
    res.set("Cache-Control", "private, no-store").json(rows.map(serializeFile));
  });
  const knownUpload = db.prepare(`SELECT f.* FROM upload_receipts r JOIN files f ON f.id=r.file_id
    WHERE r.owner_id=? AND r.upload_key=?`);
  const insertFile = db.transaction((f, key) => {
    library.checkCapacity(f.owner_id, f.size_bytes);
    db.prepare(
      `INSERT INTO files (id,owner_id,original_name,stored_name,mime_type,size_bytes,visibility,folder,description,tags,created_at)
      VALUES (@id,@owner_id,@original_name,@stored_name,@mime_type,@size_bytes,@visibility,@folder,@description,@tags,@created_at)`,
    ).run(f);
    library.record(f);
    if (key) db.prepare("INSERT INTO upload_receipts(owner_id,upload_key,file_id) VALUES (?,?,?)")
      .run(f.owner_id, key, f.id);
  });
  const library = installLibrary(app, { db, auth, vault, accounts, invalid, text, now, id, uploadDir: UPLOAD_DIR, insertFile, mediaWorker,
    serializeFile, getUser, restriction });
  const validUpload = claims => accounts.valid(claims) && !restriction(getUser(claims.id));
  installUploadParts(app, { auth, valid:validUpload, getUser, db, uploadDir:UPLOAD_DIR,
    checkCapacity:library.checkCapacity, knownUpload, publish:publishUpload, invalid, text });
  app.post("/api/files/upload", auth, upload.single("file"), (req,res) => publishUpload(req,res,req.get("X-Upload-Key")));
  async function publishUpload(req, res, key) {
    if (!req.file) return res.status(400).json({ error: "Selecione um arquivo." });
    let saved, status;
    try {
      if (key !== undefined && !/^[a-f0-9]{32}$/.test(key)) throw invalid("Identificador de envio inválido.");
      const verified = await verifyUpload(req.file);
      if (!validUpload(req.user)) {
        fs.rmSync(req.file.path, { force: true });
        return res.sendStatus(401);
      }
      const existing = key && knownUpload.get(req.user.id, key);
      if (existing) {
        fs.rmSync(req.file.path, { force: true });
        saved = existing;
        status = 200;
      } else {
        const body = req.body || {};
        const visibility = body.visibility ?? "private";
        if (!["public", "followers", "private"].includes(visibility))
          throw invalid("Visibilidade inválida.");
        saved = {
          id: id(),
          owner_id: req.user.id,
          original_name: text(req.file.originalname, "Nome do arquivo", 255, { required: true }),
          stored_name: req.file.filename,
          mime_type: verified.mimetype,
          size_bytes: verified.size,
          sha256: verified.sha256,
          visibility,
          folder: bodyText(body, "folder", "", "Pasta", 255),
          description: bodyText(body, "description", "", "Descrição", 5000),
          tags: bodyText(body, "tags", "", "Tags", 500),
          created_at: now(),
        };
        insertFile.immediate(saved, key);
        status = 201;
      }
    } catch (error) {
      fs.rmSync(req.file.path, { force: true });
      throw error;
    }
    if (status === 201) mediaWorker.prepare(saved);
    res.status(status).json(serializeFile(saved));
  }
  const ownsMoveFile = db.prepare("SELECT 1 FROM files WHERE id=? AND owner_id=?");
  const moveFileToFolder = db.prepare("UPDATE files SET folder=? WHERE id=? AND owner_id=?");
  const moveOwnedFiles = db.transaction((ownerId, ids, folder) => {
    if (!ids.every((fileId) => ownsMoveFile.get(fileId, ownerId))) return false;
    library.ensureFolder(ownerId, folder);
    for (const fileId of ids) moveFileToFolder.run(folder, fileId, ownerId);
    return true;
  });
  app.patch("/api/files/batch/folder", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { ids, folder } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 ||
        ids.some((value) => typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) ||
        new Set(ids).size !== ids.length) throw invalid("Selecione de 1 a 50 arquivos diferentes.");
    if (typeof folder !== "string") throw invalid("Escolha a pasta de destino.");
    const nextFolder = text(folder, "Pasta", 255);
    if (!moveOwnedFiles.immediate(req.user.id, ids, nextFolder))
      return res.status(404).json({ error: "Algum arquivo não está mais disponível. Nenhum arquivo foi movido." });
    return res.json({ moved: ids.length, folder: nextFolder });
  });
  app.patch("/api/files/folders/rename", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const from = text(req.body?.from, "Pasta atual", 255, { required: true });
    const to = text(req.body?.to, "Novo nome", 255, { required: true });
    if (from === to) throw invalid("Escolha um nome diferente.");
    const result = library.rename.immediate(req.user.id, from, to);
    if (result.missing) return res.status(404).json({ error: "Esta pasta não está mais disponível." });
    if (result.conflict) return res.status(409).json({ error: "Já existe uma pasta com esse nome. Escolha outro." });
    return res.json({ folder: to, renamed: result.renamed });
  });
  app.patch("/api/files/:id", auth, (req, res) => {
    const f = db
      .prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
      .get(req.params.id, req.user.id);
    if (!f) return res.status(404).json({ error: "Arquivo não encontrado." });
    const body = req.body || {};
    const visibility = body.visibility ?? f.visibility;
    if (!["public", "followers", "private"].includes(visibility))
      throw invalid("Visibilidade inválida.");
    const name = bodyText(body, "name", f.original_name, "Nome do arquivo", 255, {
      required: true,
    });
    if (/[\/\\\x00-\x1f]/.test(name)) throw invalid("Nome de arquivo inválido.");
    checkName(name);
    const nextFolder = bodyText(body, "folder", f.folder || "", "Pasta", 255);
    db.prepare(
      "UPDATE files SET original_name=?,visibility=?,folder=?,description=?,tags=? WHERE id=?",
    ).run(
      name,
      visibility,
      nextFolder,
      bodyText(body, "description", f.description || "", "Descrição", 5000),
      bodyText(body, "tags", f.tags || "", "Tags", 500),
      f.id,
    );
    library.ensureFolder(req.user.id, nextFolder);
    res.json(
      serializeFile(db.prepare("SELECT * FROM files WHERE id=?").get(f.id)),
    );
  });
  app.delete("/api/files/:id", auth, (req, res) => {
    const f = db
      .prepare("SELECT * FROM files WHERE id=? AND owner_id=?")
      .get(req.params.id, req.user.id);
    if (!f) return res.status(404).json({ error: "Arquivo não encontrado." });
    db.transaction(() => {
      library.trash(f);
      db.prepare("DELETE FROM posts WHERE file_id=? AND trim(content)=''").run(
        f.id,
      );
      db.prepare("UPDATE posts SET file_id=NULL, image_alt='' WHERE file_id=?").run(f.id);
      db.prepare("UPDATE post_drafts SET image_alt='' WHERE file_id=?").run(f.id);
      db.prepare("DELETE FROM files WHERE id=?").run(f.id);
    })();
    mediaWorker.discard(f.id);
    res.status(204).end();
  });
  installFileShares(app, { db, auth, invalid, now, uploadDir: UPLOAD_DIR, restriction });
  const textPreviewBytes = 64 * 1024;
  // Only an owner can cause a remote read. Re-check session and permissions after I/O.
  const ownedFile=db.prepare("SELECT * FROM files WHERE id=? AND owner_id=?");
  async function recoverMissing(req,res,next) {
    const file=ownedFile.get(req.params.id,req.user.id);
    if (!file || !canAccessFile(req.user.id,file) || fs.existsSync(path.join(UPLOAD_DIR,file.stored_name)))
      return next();
    try {
      // A metadata probe or resumed download should not hydrate an entire
      // object on disk. Preserve full recovery for old, unindexed replicas.
      if (req.path.endsWith("/download") && (req.method==="HEAD" || req.headers.range)) {
        res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
        const current=()=>{
          const fresh=ownedFile.get(file.id,req.user.id);
          return fresh?.stored_name===file.stored_name && fresh.size_bytes===file.size_bytes
            && accounts.valid(req.user) && !restriction(getUser(req.user.id)) && canAccessFile(req.user.id,fresh);
        };
        if (await library.streamReplica(req,res,file,current,{download:true})) return;
      }
      await library.restoreReplica(req.user.id,file.id);
    } catch {
      return res.set({"Cache-Control":"private, no-store","Retry-After":"30"}).status(503)
        .json({error:"Cópia indisponível ou inválida. Tente novamente em instantes."});
    }
    if (!res.destroyed) auth(req,res,next);
  }
  app.get("/api/files/:id/preview", auth, recoverMissing, async (req, res) => {
    const f = db.prepare("SELECT * FROM files WHERE id=?").get(req.params.id);
    res.set("Cache-Control", "private, no-store");
    if (!f || !canAccessFile(req.user.id, f))
      return res.status(403).json({ error: "Você não tem permissão para visualizar este arquivo." });
    const absolute = path.join(UPLOAD_DIR, f.stored_name);
    if (f.mime_type === "text/plain") {
      let handle;
      try {
        handle = await fs.promises.open(absolute, "r");
        const buffer = Buffer.alloc(textPreviewBytes + 1);
        let length = 0;
        while (length < buffer.length) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
          if (!bytesRead) break;
          length += bytesRead;
        }
        const truncated = length > textPreviewBytes;
        const bytes = buffer.subarray(0, Math.min(length, textPreviewBytes));
        const preview = new TextDecoder().decode(bytes, { stream: truncated });
        return res.set("X-Content-Type-Options", "nosniff").json({ text: preview, truncated });
      } catch (error) {
        if (error.code === "ENOENT") return res.status(404).json({ error: "Arquivo não está disponível no servidor." });
        throw error;
      } finally {
        await handle?.close();
      }
    }
    if (f.mime_type === "image/svg+xml" || !/^(image|video|audio)\//.test(f.mime_type || ""))
      return res.status(415).json({ error: "Este formato não tem prévia." });
    if (!fs.existsSync(absolute))
      return res
        .status(404)
        .json({ error: "Mídia não está disponível no servidor." });
    res.setHeader("Content-Type", f.mime_type);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    edgeEligibility(res,f);
    res.sendFile(absolute);
  });
  app.get("/api/files/:id/download", auth, recoverMissing, (req, res) => {
    const f = db.prepare("SELECT * FROM files WHERE id=?").get(req.params.id);
    if (!f || !canAccessFile(req.user.id, f))
      return res
        .status(403)
        .json({ error: "Você não tem permissão para acessar este arquivo." });
    const absolute = path.join(UPLOAD_DIR, f.stored_name);
    if (!fs.existsSync(absolute))
      return res
        .status(404)
        .json({ error: "Arquivo não está disponível no servidor." });
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type("application/octet-stream").download(absolute, f.original_name);
  });
  app.get("/api/users/:username/files", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const u = db
      .prepare("SELECT * FROM users WHERE username=?")
      .get(req.params.username.toLowerCase());
    if (!u || !canSeeUser(req.user.id, u.id))
      return res.status(404).json({ error: "Perfil não encontrado." });
    const rows = db
      .prepare("SELECT * FROM files WHERE owner_id=? ORDER BY created_at DESC")
      .all(u.id)
      .filter((f) => canAccessFile(req.user.id, f));
    res.set("Cache-Control", "private, no-store").json(rows.map(serializeFile));
  });
  return { insertFile, moveOwnedFiles, documents:library.documents };
}
