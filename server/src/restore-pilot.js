import {backupKey,verifySnapshot} from "./pilot-encrypted-backup.js";
import {cp,mkdir,realpath,stat,rename,writeFile,readFile} from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import {finishRestoredFields} from "./security/upgrade-restored-fields.js";
import {rotateFields} from "./security/rotate-fields.js";
import {migrate} from "./migrations.js";
import {verifyBackup,backupFormat,backupInventory} from "./pilot-backup-integrity.js";
import {resolveBackup} from "./pilot-config.js";

try {
  const [source,target,option,...extra]=process.argv.slice(2);
  if(extra.length || (option!==undefined && option!=="--rotate-fields")) throw Error("Opção de restauração inválida.");
  if(!source||!target) throw Error("Informe o backup e uma nova pasta externa.");
  const root=await realpath(source);
  const key=backupKey();
  await verifySnapshot(root,key);
  const destination=resolveBackup(target,{data:root,uploads:root});
  await mkdir(destination,{mode:0o700});
  if(key) await verifySnapshot(root,key,destination);
  else for(const entry of ["data","uploads","backup.json"])
    await cp(path.join(root,entry),path.join(destination,entry),{recursive:true,force:false,errorOnExist:true});
  await verifyBackup(destination);
  await rename(path.join(destination,"backup.json"),path.join(destination,"source-manifest.json"));
  const db=new Database(path.join(destination,"data","datatree.sqlite"),{fileMustExist:true});
  try {
    if (db.pragma("integrity_check",{simple:true})!=="ok"||db.pragma("foreign_key_check").length)
      throw Error("Banco restaurado inconsistente.");
    const has=name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    const inventory=["files","file_snapshots","text_edits"].filter(has)
      .map(table=>"SELECT stored_name FROM "+table).join(" UNION ALL ");
    if(!has("files")) throw Error("Biblioteca ausente.");
    for (const {stored_name} of db.prepare(inventory).iterate()) {
      if (path.basename(stored_name)!==stored_name || !(await stat(path.join(destination,"uploads",stored_name))).isFile())
        throw Error("Biblioteca incompleta.");
    }
    if(has("users")) migrate(db);
    if(option==="--rotate-fields") {
      const oldKey=process.env.FIELD_SECRET || process.env.JWT_SECRET ||
        await readFile(path.join(destination,"data",".jwt-secret"),"utf8");
      if (!has("users")) throw Error("Base sem cadastro de contas para rotação.");
      db.pragma("secure_delete = ON");
      const count=rotateFields(db,oldKey,process.env.NEXT_FIELD_SECRET);
      finishRestoredFields(db,process.env.NEXT_FIELD_SECRET);
      console.log("Campos protegidos novamente na cópia:",count);
    }
    db.transaction(()=>{
      if(has("users")) db.exec("INSERT OR IGNORE INTO account_security(user_id) SELECT id FROM users");
      if(has("sessions")) db.prepare("UPDATE sessions SET revoked_at=? WHERE revoked_at IS NULL").run(Date.now());
      if(has("account_security")) db.exec("UPDATE account_security SET pending=NULL,reject_legacy=1");
      if(has("email_codes")) db.exec("DELETE FROM email_codes");
      if(has("ai_consent")) db.exec("DELETE FROM ai_consent");
      // The source installation still owns the remote objects. Discard only the
      // derived queue in this verified copy, including pending remote deletes.
      // A real destination is always a SHA-256 digest, never this sentinel.
      if(has("replica_jobs")) db.exec("DELETE FROM replica_jobs");
      if(has("replica_preferences")) db.exec("UPDATE replica_preferences SET scope='restored'");
      // A queued item may already have been sent or cancelled after this snapshot.
      if(has("chat_schedule")) db.exec("UPDATE chat_schedule SET failed=1 WHERE failed=0");
      if(has("chat_once")) db.exec("UPDATE chat_once SET stored_name=NULL, expires=0");
    })();
    if (db.pragma("integrity_check",{simple:true})!=="ok"||db.pragma("foreign_key_check").length)
      throw Error("Falha de integridade após atualizar a cópia.");
  } finally {db.close();}
  const files=await backupInventory(destination);
  const marker=path.join(destination,"backup.json");
  await writeFile(marker+".tmp",JSON.stringify({format:backupFormat,createdAt:new Date().toISOString(),files},null,2)+"\n",{flag:"wx",mode:0o600});
  await rename(marker+".tmp",marker);
  await verifyBackup(destination);
  console.log("Restauração em pasta nova verificada. Revise a retenção e os consentimentos antes de colocar online.");
} catch(error) {
  console.error("Restauração não concluída. Não utilize uma cópia incompleta.",error.message);
  process.exitCode=1;
}
