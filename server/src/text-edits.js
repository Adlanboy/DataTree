import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { verifyUpload } from "./upload-safety.js";
import { limiter } from "./security/transport.js";

const max = 65536;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const missing = res => res.status(404).json({error:"Proposta ou arquivo indisponível."});
const conflict = res => res.status(409).json({error:"O conteúdo, a permissão ou a proposta mudou. Reabra o arquivo."});
export const editableText = file => file.mime_type === "text/plain" && /\.txt$/i.test(file.original_name) && file.size_bytes <= max;

export function installTextEdits(app,{db,uploadDir,owned,id,now,invalid,canReceive,checkCapacity}) {
  // A suggestion belongs to its author until the owner accepts it as a private snapshot.
  db.exec(`CREATE TABLE IF NOT EXISTS text_edits (
    id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    grant_id TEXT NOT NULL REFERENCES file_grants(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stored_name TEXT UNIQUE NOT NULL, size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
    base TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(author_id,file_id)
  );
  CREATE INDEX IF NOT EXISTS text_edits_file ON text_edits(file_id);
  CREATE TRIGGER IF NOT EXISTS retire_text_edit AFTER DELETE ON text_edits
    WHEN NOT EXISTS(SELECT 1 FROM file_snapshots WHERE stored_name=old.stored_name)
    BEGIN INSERT OR IGNORE INTO erasure_queue(name,temporary) VALUES(old.stored_name,0); END;
  CREATE TRIGGER IF NOT EXISTS retire_moved_edits AFTER UPDATE OF folder ON files
    BEGIN DELETE FROM text_edits WHERE file_id=new.id AND grant_id IN
      (SELECT id FROM file_grants WHERE folder IS NOT NULL AND folder<>new.folder); END;`);
  const access = db.prepare(`SELECT f.*,g.id AS grant_id FROM files f JOIN file_grants g
    ON f.owner_id=g.owner_id AND (g.file_id=f.id OR g.folder=f.folder)
    WHERE f.id=? AND g.recipient_id=? AND g.mode='edit' AND (? IS NULL OR g.id=?)
    ORDER BY g.file_id IS NULL LIMIT 1`);
  function editor(fileId,author,grant=null) {
    const file = access.get(fileId,author,grant,grant);
    if (file && editableText(file) && canReceive(file.owner_id,author)) return file;
  }
  const pending = db.prepare("SELECT * FROM text_edits WHERE author_id=? AND file_id=?");
  const review = db.prepare("SELECT * FROM text_edits WHERE file_id=? AND id=?");
  const clear = db.prepare("DELETE FROM text_edits WHERE id=?");
  const base = "/api/library/received/:id/text";
  const route = "/api/library/:id/edits/:proposal";
  const limit = limiter(15,60000,req => req.user.id);
  const location = name => {
    if (path.basename(name)!==name) throw invalid("Arquivo inválido.");
    return path.join(uploadDir,name);
  };
  async function read(file) {
    const bytes = await fs.readFile(location(file.stored_name));
    if (bytes.length > max || bytes.includes(0)) throw invalid("Escolha um arquivo TXT UTF-8 de até 64 KiB.");
    const text = bytes.toString("utf8");
    if (!Buffer.from(text).equals(bytes)) throw invalid("Este TXT não está em UTF-8.");
    return {text,sha256:hash(bytes)};
  }
  const fingerprint = (file,digest) => hash(JSON.stringify([file.id,file.grant_id,file.original_name,digest]));
  app.get(base,async(req,res) => {
    const user=req.user.id, file=editor(req.params.id,user);
    if (!file) return missing(res);
    const contents=await read(file);
    if (!editor(file.id,user,file.grant_id)) return missing(res);
    res.json({text:contents.text,base:fingerprint(file,contents.sha256),pending:pending.get(user,file.id)?.id});
  });
  app.post(base,limit,async(req,res) => {
    const user=req.user.id, file=editor(req.params.id,user);
    if (!file) return missing(res);
    const {text,base}=req.body || {};
    if (typeof text!=="string" || !text.length || text.includes("\0") || Buffer.byteLength(text)>max ||
      Buffer.from(text).toString()!==text) throw invalid("Envie texto UTF-8 de até 64 KiB.");
    const current=await read(file);
    if (base!==fingerprint(file,current.sha256) || pending.get(user,file.id)) return conflict(res);
    if (text===current.text) throw invalid("Faça uma alteração antes de enviar.");
    checkCapacity(user,Buffer.byteLength(text));
    const name=id(), target=location(name);
    let saved=false;
    await fs.writeFile(target,text,{flag:"wx",mode:0o600});
    try {
      const scan=await verifyUpload({path:target,originalname:file.original_name,mimetype:"text/plain"});
      const proposal=id();
      saved=db.transaction(()=>{
        const latest=editor(file.id,user,file.grant_id);
        if (!latest || latest.stored_name!==file.stored_name || latest.original_name!==file.original_name ||
            pending.get(user,file.id)) return false;
        checkCapacity(user,scan.size);
        db.prepare("INSERT INTO text_edits VALUES(?,?,?,?,?,?,?,?,?)")
          .run(proposal,file.id,file.grant_id,user,name,scan.size,scan.sha256,base,now());
        return true;
      }).immediate();
      if (!saved) return conflict(res);
      res.status(201).json({id:proposal});
    } finally { if (!saved) await fs.rm(target,{force:true}); }
  });
  app.delete(base+"/:proposal",(req,res)=>{
    const row=pending.get(req.user.id,req.params.id);
    if (row?.id!==req.params.proposal) return missing(res);
    clear.run(row.id);
    res.sendStatus(204);
  });
  function allowed(req) {
    const {id:fileId,proposal}=req.params;
    const row=review.get(fileId,proposal);
    if (!row || !owned.get(fileId,req.user.id)) return;
    const file=editor(fileId,row.author_id,row.grant_id);
    if (file) return {row,file};
  }
  app.get(route,async(req,res)=>{
    const item=allowed(req);
    if (!item) return missing(res);
    const {file,row}=item;
    const [before,after]=await Promise.all([read(file),read(row)]);
    if (!allowed(req)) return missing(res);
    if (row.sha256!==after.sha256 || row.base!==fingerprint(file,before.sha256)) return conflict(res);
    res.json({original:before.text,suggestion:after.text});
  });
  app.delete(route,(req,res)=>{
    if (!owned.get(req.params.id,req.user.id) || !review.get(req.params.id,req.params.proposal)) return missing(res);
    clear.run(req.params.proposal);
    res.sendStatus(204);
  });
  app.post(route+"/accept",limit,async(req,res)=>{
    const item=allowed(req);
    if (!item) return missing(res);
    const {file,row}=item;
    const before=await read(file);
    const scan=await verifyUpload({path:location(row.stored_name),originalname:file.original_name,mimetype:"text/plain"});
    const accepted=db.transaction(()=>{
      const latest=allowed(req);
      if (!latest || latest.file.stored_name!==file.stored_name || row.sha256!==scan.sha256 ||
          row.base!==fingerprint(latest.file,before.sha256)) return false;
      checkCapacity(file.owner_id,scan.size);
      const counts=db.prepare(`SELECT COUNT(*) total,MAX(sha256=?) duplicate FROM file_snapshots WHERE owner_id=? AND file_id=?`)
        .get(row.sha256,file.owner_id,file.id);
      if (counts.total>=20 || counts.duplicate) throw invalid("O histórico está cheio ou já contém esta versão.");
      db.prepare(`INSERT INTO file_snapshots(id,owner_id,file_id,stored_name,original_name,size_bytes,mime_type,
        sha256,description,tags,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(
        id(),file.owner_id,file.id,row.stored_name,file.original_name,scan.size,file.mime_type,row.sha256,
        latest.file.description,latest.file.tags,now());
      clear.run(row.id);
      return true;
    }).immediate();
    if (!accepted) return conflict(res);
    res.sendStatus(204);
  });
  const list=db.prepare(`SELECT e.id,e.author_id,e.grant_id,e.file_id AS fileId,u.username,f.original_name AS name
    FROM text_edits e JOIN files f ON f.id=e.file_id JOIN users u ON u.id=e.author_id WHERE f.owner_id=?`);
  return user=>list.all(user).filter(row=>editor(row.fileId,row.author_id,row.grant_id))
    .map(({id,fileId,username,name})=>({id,fileId,username,name}));
}
