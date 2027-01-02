import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { sha256File } from "./upload-safety.js";
import { limiter } from "./security/transport.js";

const route = "/api/library/:id/versions";
const missing = (res) => res.status(404).json({error:"Arquivo ou versão indisponível."});
const unavailable = (message) => Object.assign(new Error(message), {status:409});

export function installSnapshots(app, {db, owned, uploadDir, id, now, checkCapacity, insertFile, serializeFile, mediaWorker}) {
  // An anchor can be in files or library_trash. It is reassigned on recovery.
  db.exec(`CREATE TABLE IF NOT EXISTS file_snapshots (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id TEXT NOT NULL, stored_name TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL, mime_type TEXT NOT NULL, sha256 TEXT NOT NULL,
    description TEXT, tags TEXT, created_at TEXT NOT NULL,
    UNIQUE(owner_id,file_id,sha256)
  );
  CREATE TRIGGER IF NOT EXISTS queue_snapshot_removal AFTER DELETE ON file_snapshots
    BEGIN INSERT OR IGNORE INTO erasure_queue(name,temporary) VALUES(old.stored_name,0); END;`);
  const list = db.prepare(`SELECT id,original_name AS name,size_bytes AS size,created_at AS at
    FROM file_snapshots WHERE owner_id=? AND file_id=? ORDER BY created_at DESC,rowid DESC`);
  const find = db.prepare("SELECT * FROM file_snapshots WHERE owner_id=? AND file_id=? AND id=?");
  const source = db.prepare(`SELECT f.*,d.sha256 FROM files f JOIN file_details d ON f.id=d.file_id
    WHERE f.owner_id=? AND f.id=?`);
  const record = db.prepare(`INSERT INTO file_snapshots
    (id,owner_id,file_id,stored_name,original_name,size_bytes,mime_type,sha256,description,tags,created_at)
    VALUES (@id,@owner_id,@file_id,@stored_name,@original_name,@size_bytes,@mime_type,@sha256,@description,@tags,@created_at)`);
  const limited = limiter(15,60000,req => req.user.id);
  const active = new Set();

  app.get(route,(req,res) => {
    if (!owned.get(req.params.id,req.user.id)) return missing(res);
    res.json(list.all(req.user.id,req.params.id));
  });
  app.delete(route + "/:version",(req,res) => {
    const {id:fileId,version} = req.params;
    if (!owned.get(fileId,req.user.id)) return missing(res);
    const deleted = db.prepare("DELETE FROM file_snapshots WHERE owner_id=? AND file_id=? AND id=?")
      .run(req.user.id,fileId,version);
    if (!deleted.changes) return missing(res);
    res.sendStatus(204);
  });

  async function copy(req,res) {
    const {id:fileId,version} = req.params;
    const owner = req.user.id;
    const anchor = owned.get(fileId,owner);
    const sourceId = req.body?.sourceId ?? fileId;
    const lookup = () => version ? find.get(owner,fileId,version)
      : typeof sourceId === "string" && source.get(owner,sourceId);
    const file = lookup();
    if (!anchor || !file || path.basename(file.stored_name) !== file.stored_name) return missing(res);
    if (!version && file.mime_type !== anchor.mime_type)
      return res.status(400).json({error:"A versão precisa ter o mesmo formato do original."});
    if (active.has(owner) || active.size >= 4)
      return res.status(429).json({error:"Há cópias em andamento. Tente novamente em instantes."});
    checkCapacity(owner,file.size_bytes);
    const location = path.join(uploadDir,file.stored_name);
    const stored = id();
    const target = path.join(uploadDir,stored);
    let copied = false;
    active.add(owner);
    try {
      const stat = await fs.lstat(location);
      if (!stat.isFile() || stat.size !== file.size_bytes) throw unavailable("Arquivo incompleto.");
      await fs.copyFile(location,target,constants.COPYFILE_EXCL);
      copied = true;
      const hash = await sha256File(target);
      if ((file.sha256 && file.sha256 !== hash) || (await fs.stat(target)).size !== file.size_bytes)
        throw unavailable("A integridade da versão não pôde ser confirmada.");
      const result = {...file,id:id(),stored_name:stored,file_id:fileId,sha256:hash,created_at:now(),visibility:"private",folder:""};
      db.transaction(() => {
        if (!owned.get(fileId,owner) || lookup()?.stored_name !== file.stored_name)
          throw unavailable("O arquivo mudou durante a cópia.");
        if (version) return insertFile(result);
        checkCapacity(owner,file.size_bytes);
        if (db.prepare("SELECT 1 FROM file_snapshots WHERE owner_id=? AND file_id=? AND sha256=?").get(owner,fileId,hash))
          throw unavailable("Esse conteúdo já está no histórico.");
        if (list.all(owner,fileId).length >= 20) throw unavailable("Limite de 20 versões. Remova uma versão primeiro.");
        record.run(result);
      }).immediate();
      copied = false;
      if (version) mediaWorker.prepare(result);
      res.status(201).json(version ? serializeFile(result) : list.all(owner,fileId));
    } catch (error) {
      if (copied) await fs.rm(target,{force:true});
      if (error.status === 409) return res.status(409).json({error:error.message});
      if (error.code === "ENOENT") return missing(res);
      throw error;
    } finally { active.delete(owner); }
  }
  app.post(route,limited,copy);
  app.post(route + "/:version/restore",limited,copy);
}
