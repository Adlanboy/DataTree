import {cp,mkdir,realpath,stat} from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import {verifyBackup} from "./pilot-backup-integrity.js";
import {resolveBackup} from "./pilot-config.js";

try {
  const [source,target]=process.argv.slice(2);
  if(!source||!target) throw Error("Informe o backup e uma nova pasta externa.");
  const root=await realpath(source);
  await verifyBackup(root);
  const destination=resolveBackup(target,{data:root,uploads:root});
  await mkdir(destination,{mode:0o700});
  for(const entry of ["data","uploads","backup.json"])
    await cp(path.join(root,entry),path.join(destination,entry),{recursive:true,force:false,errorOnExist:true});
  await verifyBackup(destination);
  const db=new Database(path.join(destination,"data","datatree.sqlite"),{fileMustExist:true});
  try {
    if (db.pragma("integrity_check",{simple:true})!=="ok"||db.pragma("foreign_key_check").length)
      throw Error("Banco restaurado inconsistente.");
    for (const {stored_name} of db.prepare("SELECT stored_name FROM files").iterate()) {
      if (path.basename(stored_name)!==stored_name || !(await stat(path.join(destination,"uploads",stored_name))).isFile())
        throw Error("Biblioteca incompleta.");
    }
    const has=name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    db.transaction(()=>{
      if(has("sessions")) db.prepare("UPDATE sessions SET revoked_at=? WHERE revoked_at IS NULL").run(Date.now());
      if(has("account_security")) db.exec("UPDATE account_security SET pending=NULL,reject_legacy=1");
      if(has("email_codes")) db.exec("DELETE FROM email_codes");
      if(has("ai_consent")) db.exec("DELETE FROM ai_consent");
      if(has("chat_once")) db.exec("UPDATE chat_once SET stored_name=NULL, expires=0");
    })();
  } finally {db.close();}
  console.log("Restauração em pasta nova verificada. Revise a retenção e os consentimentos antes de colocar online.");
} catch(error) {
  console.error("Restauração não concluída. Não utilize uma cópia incompleta.",error.message);
  process.exitCode=1;
}
