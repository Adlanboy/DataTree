import { randomUUID } from "node:crypto";
import { setImmediate as yieldToServer } from "node:timers/promises";

export const indexContext = row => JSON.stringify(["document-index-v1",row.owner_id,row.file_id,row.revision]);

export function installDocumentIndex(db,fields) {
  db.exec(`CREATE TABLE IF NOT EXISTS document_index (
    file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    revision TEXT NOT NULL, sealed TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS document_index_owner ON document_index(owner_id,file_id);
  CREATE TRIGGER IF NOT EXISTS document_content_changed AFTER UPDATE OF stored_name,owner_id ON files
    WHEN NEW.stored_name<>OLD.stored_name OR NEW.owner_id<>OLD.owner_id
    BEGIN DELETE FROM document_index WHERE file_id=OLD.id; END;`);
  const write=db.prepare(`INSERT INTO document_index(file_id,owner_id,revision,sealed)
    SELECT id,owner_id,@revision,@sealed FROM files WHERE id=@file_id AND owner_id=@owner_id
    ON CONFLICT(file_id) DO UPDATE SET sealed=excluded.sealed,revision=excluded.revision,owner_id=excluded.owner_id`);
  const drop=db.prepare("DELETE FROM document_index WHERE file_id=? AND owner_id=?");
  function save(owner,file,value) {
    if (!value) {drop.run(file,owner); return;}
    const row={owner_id:owner,file_id:file,revision:randomUUID()};
    if(!write.run({...row,sealed:fields.seal(value,indexContext(row))}).changes)
      throw new Error("Documento indisponível.");
  }

  // Replace legacy plaintext and seal its replacement in the same short transaction.
  const previous=db.prepare(`SELECT d.file_id,d.indexed_text,f.owner_id FROM file_details d
    JOIN files f ON f.id=d.file_id WHERE d.file_id>? AND d.indexed_text<>'' ORDER BY d.file_id LIMIT 16`);
  const clear=db.prepare("UPDATE file_details SET indexed_text='' WHERE file_id=?");
  const upgrade=db.transaction(after=>{
    const rows=previous.all(after);
    for (const row of rows) {
      save(row.owner_id,row.file_id,row.indexed_text);
      clear.run(row.file_id);
    }
    return rows.at(-1)?.file_id;
  });
  let cursor="";
  do {cursor=upgrade.immediate(cursor);} while(cursor);

  const find=db.prepare("SELECT * FROM document_index WHERE owner_id=? AND file_id=?");
  const latest=db.prepare(`SELECT f.id,f.original_name AS name FROM document_index d
    JOIN files f ON d.file_id=f.id AND f.owner_id=d.owner_id
    WHERE d.owner_id=@owner_id AND d.file_id=@file_id AND d.revision=@revision`);
  const batch=db.prepare(`SELECT * FROM document_index WHERE owner_id=? AND file_id>? ORDER BY file_id LIMIT 16`);
  const open=row=>fields.open(row.sealed,indexContext(row));
  function read(owner,file){
    const row=find.get(owner,file);
    if(!row || !latest.get(row)) return null;
    const {owner_id,file_id,revision}=row;
    return {text:open(row),valid:()=>!!latest.get({owner_id,file_id,revision})};
  }

  // Preserve literal substring search without persisting token lists or decrypted terms.
  async function search(owner,needle,valid) {
    const matches=[];
    let after="";
    for (;;) {
      if(!valid()) return [];
      const rows=batch.all(owner,after);
      for(const row of rows) {
        if(open(row).toLowerCase().includes(needle)){
          const {owner_id,file_id,revision}=row;
          matches.push({owner_id,file_id,revision});
          if(matches.length===100) break;
        }
      }
      if(rows.length<16 || matches.length===100) break;
      after=rows.at(-1).file_id;
      await yieldToServer();
    }
    return matches.map(row=>latest.get(row)).filter(Boolean);
  }
  return {save,read,search,remove:(owner,file)=>drop.run(file,owner)};
}
