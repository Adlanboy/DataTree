import {backupKey,encryptSnapshot,verifySnapshot} from "./pilot-encrypted-backup.js";
import fs from "node:fs";
import path from "node:path";
import { createHash,randomUUID } from "node:crypto";
import { backupFormat,backupInventory,verifyBackup } from "./pilot-backup-integrity.js";
import { resolveBackup } from "./pilot-config.js";

// The caller holds the pilot lock. Never copy a running database or reuse a destination.
export async function snapshot(storage,lock,target) {
  const key=backupKey();
  const destination=resolveBackup(target,storage);
  if(!fs.lstatSync(path.join(storage.data,"datatree.sqlite")).isFile())
    throw new Error("O diretório não contém um banco do DataTree.");
  fs.mkdirSync(destination,{mode:0o700});
  const omitted=new Set([lock.lock,...[".chat-once",".incoming"].map(name=>path.join(storage.uploads,name))]);
  if(key) {
    await encryptSnapshot(storage,omitted,destination,key);
    return destination;
  }
  for(const group of ["data","uploads"]){
    fs.cpSync(storage[group],path.join(destination,group),{
      recursive:true,force:false,errorOnExist:true,
      filter:source=>{
        if (omitted.has(source)) return false;
        const info=fs.lstatSync(source);
        if(!info.isDirectory() && !info.isFile()) throw new Error("Tipo de arquivo não suportado na cópia.");
        return true;
      },
    });
  }
  const files=await backupInventory(destination);
  const marker=path.join(destination,"backup.json");
  fs.writeFileSync(marker+".tmp",JSON.stringify({format:backupFormat,createdAt:new Date().toISOString(),files},null,2)+"\n",
    {flag:"wx",mode:0o600});
  fs.renameSync(marker+".tmp",marker);
  await verifyBackup(destination);
  return destination;
}

// Opt-in, before startup migrations. Older snapshots are never removed automatically.
export async function snapshotBeforeStartup(storage,lock,root,now=new Date()) {
  if(!root) return;
  if(!path.isAbsolute(root)) throw new Error("PILOT_BACKUP_DIR precisa ser uma pasta absoluta fora do projeto.");
  const key=backupKey();
  const target=fs.realpathSync(root);
  const instance=createHash("sha256").update(JSON.stringify([storage.data,storage.uploads])).digest("hex").slice(0,16);
  const prefix="datatree-"+instance+"-"+now.toISOString().slice(0,10)+"-";
  const next=resolveBackup(path.join(target,prefix+randomUUID()),storage);
  if(!fs.existsSync(path.join(storage.data,"datatree.sqlite"))) return;
  for(const item of fs.readdirSync(target,{withFileTypes:true})){
    if(!item.name.startsWith(prefix) || !item.isDirectory()) continue;
    try {
      await verifySnapshot(path.join(target,item.name),key);
      return;
    } catch {
      // Preserve incomplete archives for diagnosis, but do not count them.
      console.warn("Cópia automática anterior não passou na verificação.");
    }
  }
  return snapshot(storage,lock,next);
}
