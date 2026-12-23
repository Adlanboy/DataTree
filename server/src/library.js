import { minorStatus, protectedContactPolicy } from "./security/minors.js";
import { installDocumentIndex } from "./security/document-index.js";
import { limiter } from "./security/transport.js";
import { installTextEdits, editableText } from "./text-edits.js";
import { installSnapshots } from "./file-snapshots.js";
import { promises as fs } from "node:fs";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { installVideoEditor } from "./video-editor.js";
import { createReplicas } from "./file-replicas.js";
import { officeText, renderDocument } from "./document-preview.js";
import { storageLimit } from "./plans.js";
import { sha256File } from "./upload-safety.js";

const run = promisify(execFile);
const missing = (res) => res.status(404).json({ error: "Arquivo não encontrado." });
const inside = (name, parent) => name === parent || name.startsWith(parent + "/");

export function installLibrary(app, { db, auth, vault, accounts, invalid, text, now, id, uploadDir, insertFile, serializeFile, getUser, restriction, mediaWorker }) {
  db.exec(`CREATE TABLE IF NOT EXISTS file_details (
    file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    sha256 TEXT, favorite INTEGER NOT NULL DEFAULT 0, indexed_text TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS library_trash (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entry TEXT NOT NULL, deleted_at TEXT NOT NULL, size_bytes INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_library_trash ON library_trash(owner_id,deleted_at);
  CREATE TABLE IF NOT EXISTS library_folders (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
    PRIMARY KEY(owner_id,name)
  );
  CREATE TABLE IF NOT EXISTS file_grants (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
    folder TEXT, mode TEXT NOT NULL CHECK(mode IN ('read','edit')),
    CHECK((file_id IS NULL) <> (folder IS NULL))
  );
  CREATE INDEX IF NOT EXISTS idx_file_grants_by_recipient ON file_grants(recipient_id);
  CREATE TABLE IF NOT EXISTS file_revisions (
    id INTEGER PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL, description TEXT, tags TEXT, at TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS remember_file_update BEFORE UPDATE OF original_name,description,tags ON files
    WHEN old.original_name <> new.original_name OR old.description <> new.description OR old.tags <> new.tags
    BEGIN
      INSERT INTO file_revisions(file_id,original_name,description,tags,at)
      VALUES(old.id,old.original_name,old.description,old.tags,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
      DELETE FROM file_revisions WHERE file_id=old.id AND id NOT IN
        (SELECT id FROM file_revisions WHERE file_id=old.id ORDER BY id DESC LIMIT 20);
    END;
  CREATE INDEX IF NOT EXISTS idx_file_revisions ON file_revisions(file_id,id);`);

  const replicas = createReplicas(db, uploadDir);
  replicas.start();
  const owned = db.prepare("SELECT * FROM files WHERE id=? AND owner_id=?");
  const foldersFor = db.prepare("SELECT name FROM library_folders WHERE owner_id=? ORDER BY name");
  const addFolder = db.prepare("INSERT OR IGNORE INTO library_folders(owner_id,name) VALUES (?,?)");
  function ensureFolder(user, folder) {
    if (!folder) return;
    const parts = folder.split("/");
    let name = "";
    for (const part of parts) {
      name = name ? name + "/" + part : part;
      if (name) addFolder.run(user, name);
    }
  }
  db.transaction(() => {
    for (const row of db.prepare("SELECT DISTINCT owner_id,folder FROM files WHERE folder<>''").all())
      ensureFolder(row.owner_id, row.folder);
    db.exec("INSERT OR IGNORE INTO file_details(file_id) SELECT id FROM files");
  })();
  app.use("/api/library", auth, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
  installSnapshots(app,{db,owned,uploadDir,id,now,checkCapacity,insertFile,serializeFile,mediaWorker});
  // A historical file/folder grant does not constitute contact approval.
  // Recheck both participants on each read, edit and proposal review.
  const protectedContact = protectedContactPolicy(db,minorStatus(db));
  const blocked = db.prepare(`SELECT 1 FROM message_blocks WHERE (blocker_id=? AND blocked_id=?)
    OR (blocker_id=? AND blocked_id=?)`);
  const canReceive = (from, to) => {
    const owner = getUser(from), recipient = getUser(to);
    return owner && recipient && !restriction(owner) && !restriction(recipient)
      && !blocked.get(from,to,to,from) && protectedContact(from,to)!==false;
  };
  const edits = installTextEdits(app,{db,uploadDir,owned,id,now,invalid,canReceive,checkCapacity});
  const used = db.prepare(`SELECT
    COALESCE((SELECT SUM(size_bytes) FROM files WHERE owner_id=?),0)
    + COALESCE((SELECT SUM(size_bytes) FROM text_edits WHERE author_id=?),0)
    + COALESCE((SELECT SUM(size_bytes) FROM file_snapshots WHERE owner_id=?),0)
    + COALESCE((SELECT SUM(size_bytes) FROM library_trash WHERE owner_id=?),0) AS bytes`);
  function checkCapacity(user, bytes) {
    if (used.get(user, user, user, user).bytes + bytes > storageLimit(db, user))
      throw invalid("Espaço insuficiente. Esvazie a lixeira ou libere espaço antes de enviar.");
  }
  const record = (file) => {
    ensureFolder(file.owner_id, file.folder);
    replicas.added(file);
    db.prepare("INSERT INTO file_details(file_id,sha256) VALUES (?,?)").run(file.id, file.sha256 ?? null);
  };
  const trash = (file) => db.prepare("INSERT INTO library_trash(id,owner_id,entry,deleted_at,size_bytes) VALUES (?,?,?,?,?)")
    .run(file.id, file.owner_id, JSON.stringify(file), now(), file.size_bytes);

  const rename = db.transaction((user, from, to) => {
    const folders = foldersFor.all(user).map((r) => r.name);
    if (!folders.includes(from)) return { missing: true };
    if (folders.includes(to) || inside(to, from)) return { conflict: true };
    let renamed = 0;
    for (const folder of folders.filter((value) => inside(value, from))) {
      const name = to + folder.slice(from.length);
      if (name.length > 255) throw invalid("Nome de subpasta muito longo.");
      db.prepare("DELETE FROM library_folders WHERE owner_id=? AND name=?").run(user, folder);
      ensureFolder(user, name);
      db.prepare("UPDATE file_grants SET folder=? WHERE owner_id=? AND folder=?").run(name, user, folder);
      renamed += db.prepare("UPDATE files SET folder=? WHERE owner_id=? AND folder=?").run(name, user, folder).changes;
    }
    return { renamed };
  });
  installVideoEditor(app,{ db, uploadDir, mediaWorker, invalid, insertFile, serializeFile, now, id });
  const shared = db.prepare(`SELECT f.*,g.mode,u.username FROM files f JOIN file_grants g
    ON g.owner_id=f.owner_id AND (g.file_id=f.id OR g.folder=f.folder)
    JOIN users u ON u.id=f.owner_id WHERE g.recipient_id=? AND (? IS NULL OR f.id=?)
    ORDER BY g.mode ASC`);
  const authorized = (user, fileId) => shared.all(user, fileId, fileId).find((r) => canReceive(r.owner_id, user));
  app.get("/api/library", (req, res) => {
    const user = req.user.id;
    const rows = db.prepare(`SELECT f.id,d.favorite,d.sha256 FROM files f JOIN file_details d ON f.id=d.file_id
      WHERE owner_id=?`).all(user);
    const hashes = new Map();
    for (const row of rows) if (row.sha256) hashes.set(row.sha256, (hashes.get(row.sha256) || 0) + 1);
    const received = new Map(), permitted = new Map();
    for (const row of shared.all(user, null, null)) {
      if (!permitted.has(row.owner_id)) permitted.set(row.owner_id,canReceive(row.owner_id,user));
      if (received.has(row.id) || !permitted.get(row.owner_id)) continue;
      received.set(row.id, { id: row.id, name: row.original_name, username: row.username, description: row.description,
        textEditable: row.mode==="edit" && editableText(row), mode: row.mode, downloadUrl: "/api/library/received/" + row.id + "/download" });
    }
    res.json({
      replicas: replicas.status(user), videoEditing: mediaWorker.editing,
      limit: storageLimit(db, user), used: used.get(user, user, user, user).bytes,
      indexed: db.prepare("SELECT file_id FROM document_index WHERE owner_id=?").pluck().all(user),
      favorites: rows.filter((f) => f.favorite).map((f) => f.id),
      duplicates: rows.filter((f) => hashes.get(f.sha256) > 1).map((f) => f.id),
      folders: foldersFor.all(user).map((row) => row.name),
      trash: db.prepare(`SELECT id,json_extract(entry,'$.original_name') AS name,size_bytes AS size,deleted_at AS deletedAt
        FROM library_trash WHERE owner_id=? ORDER BY deleted_at DESC`).all(user),
      grants: db.prepare(`SELECT g.id,g.folder,g.mode,f.original_name AS name,u.username FROM file_grants g
        JOIN users u ON u.id=g.recipient_id LEFT JOIN files f ON f.id=g.file_id WHERE g.owner_id=?`).all(user),
      edits: edits(user), received: [...received.values()],
    });
  });
  app.put("/api/library/replicas", (req,res) => {
    const state = replicas.status(req.user.id);
    if (typeof req.body?.enabled !== "boolean" || req.body.enabled && (!state?.provider || state.accepted && !state.enabled))
      throw invalid("O destino não está disponível. Confira as configurações do armazenamento.");
    replicas.setEnabled.immediate(req.user.id,req.body.enabled);
    res.status(204).end();
  });
  app.post("/api/library/:id/restore-replica", async (req,res) => {
    try {
      if (!await replicas.restore(req.user.id,req.params.id))
        return res.status(409).json({ error: "O arquivo local já existe ou ainda não há uma cópia disponível." });
      res.status(204).end();
    } catch { res.status(503).json({ error: "Não foi possível recuperar e verificar a réplica." }); }
  });
  app.post("/api/library/folders", (req, res) => {
    const name = text(req.body?.folder, "Pasta", 255, { required: true });
    if (name.split("/").some((part) => !part.trim() || [".", ".."].includes(part))) throw invalid("Pasta inválida.");
    db.transaction(ensureFolder).immediate(req.user.id, name);
    res.status(201).json({ name });
  });
  app.put("/api/library/:id/favorite", (req, res) => {
    if (typeof req.body?.favorite !== "boolean") throw invalid("Favorito inválido.");
    if (!owned.get(req.params.id, req.user.id)) return missing(res);
    db.prepare("UPDATE file_details SET favorite=? WHERE file_id=?").run(Number(req.body.favorite), req.params.id);
    res.status(204).end();
  });
  app.post("/api/library/grants", (req, res) => {
    const owner = req.user.id;
    const { fileId = null, folder = null, mode, username } = req.body || {};
    if (!["read", "edit"].includes(mode) || (typeof fileId === "string") === (typeof folder === "string")
        || (fileId !== null && typeof fileId !== "string") || (folder !== null && typeof folder !== "string"))
      throw invalid("Selecione um arquivo ou uma pasta e o nível de acesso.");
    const target = db.prepare("SELECT id FROM users WHERE username=?").get(text(username,"Usuário",100).toLowerCase());
    if (!target || owner === target.id || !canReceive(owner, target.id)) return missing(res);
    if (fileId !== null ? !owned.get(fileId, owner) : !folder || !foldersFor.all(owner).some((r) => r.name === folder))
      return missing(res);
    db.transaction(() => {
      db.prepare("DELETE FROM file_grants WHERE owner_id=? AND recipient_id=? AND file_id IS ? AND folder IS ?")
        .run(owner, target.id, fileId, folder);
      db.prepare("INSERT INTO file_grants(id,owner_id,recipient_id,file_id,folder,mode) VALUES (?,?,?,?,?,?)")
        .run(id(), owner, target.id, fileId, folder, mode);
    })();
    res.status(204).end();
  });
  app.delete("/api/library/grants/:id", (req, res) => {
    db.prepare("DELETE FROM file_grants WHERE id=? AND owner_id=?").run(req.params.id, req.user.id);
    res.status(204).end();
  });
  app.get("/api/library/received/:id/download", (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (!file) return missing(res);
    res.set("X-Content-Type-Options","nosniff").type("application/octet-stream")
      .download(file.stored_name, file.original_name, { root: uploadDir, cacheControl: false });
  });
  app.patch("/api/library/received/:id", (req, res) => {
    const file = authorized(req.user.id, req.params.id);
    if (file?.mode !== "edit") return missing(res);
    db.prepare("UPDATE files SET description=? WHERE id=?").run(text(req.body?.description,"Descrição",5000),file.id);
    res.status(204).end();
  });
  app.get("/api/library/:id/revisions", (req,res) => {
    if (!owned.get(req.params.id,req.user.id)) return missing(res);
    res.json(db.prepare(`SELECT id,original_name AS name,tags,description,at FROM file_revisions
      WHERE file_id=? ORDER BY id DESC`).all(req.params.id));
  });
  app.post("/api/library/:id/revisions/:revision", (req,res) => {
    const file = owned.get(req.params.id,req.user.id);
    const rev = db.prepare("SELECT * FROM file_revisions WHERE file_id=? AND id=?").get(req.params.id,req.params.revision);
    if (!file || !rev) return missing(res);
    db.prepare("UPDATE files SET original_name=?,description=?,tags=? WHERE id=?")
      .run(rev.original_name,rev.description,rev.tags,file.id);
    res.status(204).end();
  });
  app.post("/api/library/trash/:id/restore", (req,res) => {
    const restored = db.transaction(() => {
      const row = db.prepare("SELECT entry FROM library_trash WHERE id=? AND owner_id=?").get(req.params.id,req.user.id);
      if (!row) return;
      const file = { ...JSON.parse(row.entry), id: id(), visibility: "private", folder: "", created_at: now() };
      db.prepare("UPDATE file_snapshots SET file_id=? WHERE owner_id=? AND file_id=?")
        .run(file.id,req.user.id,req.params.id);
      db.prepare("DELETE FROM library_trash WHERE id=?").run(req.params.id);
      insertFile(file);
      return file;
    }).immediate();
    if (!restored) return missing(res);
    res.status(201).json(serializeFile(restored));
  });
  app.delete("/api/library/trash/:id", async (req,res) => {
    const row = db.transaction(() => {
      const entry = db.prepare("DELETE FROM library_trash WHERE id=? AND owner_id=? RETURNING entry")
        .get(req.params.id,req.user.id);
      if (entry) db.prepare("DELETE FROM file_snapshots WHERE owner_id=? AND file_id=?").run(req.user.id,req.params.id);
      return entry;
    }).immediate();
    if (!row) return missing(res);
    const file = JSON.parse(row.entry);
    if (path.basename(file.stored_name) === file.stored_name) await fs.rm(path.join(uploadDir, file.stored_name), { force: true });
    res.status(204).end();
  });
  app.post("/api/library/:id/copy", async (req, res) => {
    const file = owned.get(req.params.id, req.user.id);
    if (!file) return missing(res);
    const folder = text(req.body?.folder ?? "", "Pasta", 255);
    const gzip = req.body?.gzip === true;
    const copy = { ...file, id: id(), stored_name: id(), folder, visibility: "private", created_at: now() };
    const from = path.join(uploadDir, file.stored_name), to = path.join(uploadDir, copy.stored_name);
    checkCapacity(req.user.id, gzip ? 0 : file.size_bytes);
    try {
      if (gzip) {
        copy.original_name = file.original_name.slice(0,252) + ".gz";
        copy.mime_type = "application/gzip";
        await pipeline(createReadStream(from), createGzip(), createWriteStream(to, { flags: "wx" }));
      } else await fs.copyFile(from, to);
      copy.size_bytes = (await fs.stat(to)).size;
      copy.sha256 = await sha256File(to);
      if (copy.size_bytes > 50 * 1024 ** 2 || !owned.get(file.id, req.user.id)) throw invalid("Cópia indisponível.");
      insertFile(copy);
    } catch (error) { await fs.rm(to, { force: true }); throw error; }
    res.status(201).json(serializeFile(copy));
  });

  const documents=installDocumentIndex(db,vault);
  const searching=new Set(), extracting=new Map();
  app.post("/api/library/search",limiter(30,60000,req=>req.user.id),async (req,res)=>{
    const owner=req.user.id;
    const needle=text(req.body?.query,"Pesquisa",128,{required:true}).toLowerCase();
    if(searching.has(owner) || searching.size>=4) return res.status(429).json({error:"Busca ocupada. Tente novamente."});
    searching.add(owner);
    try {
      const rows=await documents.search(owner,needle,()=>!res.destroyed && db.open && accounts.valid(req.user));
      if (!res.destroyed) auth(req,res,()=>res.json(rows));
    } finally {searching.delete(owner);}
  });
  app.delete("/api/library/:id/index",(req,res)=>{
    const file=owned.get(req.params.id,req.user.id);
    if(!file) return missing(res);
    extracting.delete(file.id);
    documents.remove(req.user.id,file.id);
    res.sendStatus(204);
  });

  let running = 0;
  app.get("/api/library/:id/page/:page", showPreview);
  app.get("/api/library/:id/document", showPreview);
  async function showPreview(req,res) {
    const file = owned.get(req.params.id, req.user.id);
    const page = req.params.page === undefined ? null : Number(req.params.page);
    if (!file || path.basename(file.stored_name) !== file.stored_name ||
        (page !== null && (file.mime_type !== "application/pdf" || !Number.isInteger(page) || page < 1 || page > 1000)))
      return missing(res);
    if (running >= 2) return res.status(429).json({ error: "Conversões ocupadas." });
    running++;
    try {
      const {body,count} = await renderDocument(file, uploadDir, page, req.query.text === "1");
      if (owned.get(file.id,req.user.id)?.stored_name !== file.stored_name) return missing(res);
      if (count) res.set("X-Page-Count",String(count));
      if (Buffer.isBuffer(body)) res.type("image/jpeg").send(body);
      else res.json(body);
    } catch (error) {
      if (error.code === "ENOENT") return res.status(503).json({error:"Conversor indisponível."});
      res.status(422).json({ error: "Página ou documento indisponível. Confira o formato e os limites da prévia." });
    } finally { running--; }
  }
  app.post("/api/library/:id/extract", async (req,res) => {
    const file = owned.get(req.params.id,req.user.id);
    if (!file) return missing(res);
    if (running >= 2) return res.status(429).json({ error: "Conversões ocupadas. Tente novamente em instantes." });
    if(extracting.has(file.id)) return res.status(409).json({error:"Documento já está sendo indexado."});
    const task=Symbol();
    extracting.set(file.id,task);
    running++;
    try {
      const result = (await extractText(file,uploadDir)).slice(0,64 * 1024);
      if (owned.get(file.id,req.user.id)?.stored_name !== file.stored_name) return missing(res);
      if(extracting.get(file.id)!==task) return res.status(409).json({error:"Indexação cancelada."});
      if(!res.destroyed) auth(req,res,()=>{
        documents.save(req.user.id,file.id,result);
        res.json({text:result});
      });
    } catch {
      res.status(422).json({ error: "Não foi possível ler o documento. Confira o formato e as ferramentas de conversão." });
    } finally {
      if(extracting.get(file.id)===task) extracting.delete(file.id);
      running--;
    }
  });
  return { documents, ensureFolder, rename, checkCapacity, record, trash, restoreReplica: replicas.restore, streamReplica: replicas.stream };
}

async function extractText(file,uploadDir) {
  const input = path.join(uploadDir, file.stored_name);
  const opts = { timeout: 20_000, maxBuffer: 2 * 1024 * 1024 };
  if (file.mime_type === "text/plain") {
    const handle = await fs.open(input, "r");
    try {
      const {bytesRead,buffer} = await handle.read(Buffer.alloc(64 * 1024),0,64*1024,0);
      return buffer.toString("utf8",0,bytesRead);
    } finally { await handle.close(); }
  }
  if (/^image\/(png|jpeg|webp)$/.test(file.mime_type)) {
    return (await run("tesseract", [input, "stdout", "-l", process.env.DATATREE_OCR_LANGUAGE || "eng"], opts)).stdout;
  }
  if (file.mime_type === "application/pdf") return (await run("pdftotext", ["-l","20",input,"-"],opts)).stdout;
  return officeText(file,uploadDir);
}
