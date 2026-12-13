import path from "node:path";
import { unlink } from "node:fs/promises";

// Enqueue and detach in one transaction. Only server-generated storage names
// are used, never request paths. Interrupted unlinks resume on the next start.
export function installErasure(app,{db,auth,accounts,uploadDir}) {
  db.exec(`CREATE TABLE IF NOT EXISTS erasure_queue(
    name TEXT NOT NULL, temporary INTEGER NOT NULL, PRIMARY KEY(name,temporary)
  )`);
  const queue=db.prepare("INSERT OR IGNORE INTO erasure_queue VALUES (?,?)");
  const batch=db.prepare("SELECT name,temporary FROM erasure_queue LIMIT 100");
  const done=db.prepare("DELETE FROM erasure_queue WHERE name=? AND temporary=?");
  let draining;
  async function purge() {
    for (const {name,temporary} of batch.all()) {
      if (!/^[a-zA-Z0-9_-]+(?:\.mp4)?$/.test(name)) continue;
      const file=path.join(uploadDir,temporary?".chat-once":"",name);
      try { await unlink(file); }
      catch (e) { if (e.code!=="ENOENT") continue; }
      if (!db.open) return;
      done.run(name,temporary);
    }
  }
  const retry=()=>{
    if (!draining) draining=purge().catch(()=>console.error('Falha ao processar remoções.')).finally(()=>{draining=null;});
    return draining;
  };
  const tick=setInterval(()=>db.open?retry():clearInterval(tick),30000);
  tick.unref();
  retry();
  const erase=db.transaction((user)=>{
    for (const file of db.prepare("SELECT stored_name,id FROM files WHERE owner_id=?").all(user)) {
      queue.run(file.stored_name,0);
      queue.run("compact-"+file.id+".mp4",0);
    }
    for (const row of db.prepare("SELECT entry FROM library_trash WHERE owner_id=?").all(user))
      queue.run(JSON.parse(row.entry).stored_name,0);
    for (const row of db.prepare(`SELECT o.stored_name FROM chat_once o JOIN messages m ON m.id=o.message_id
      WHERE (m.sender_id=? OR m.receiver_id=?) AND o.stored_name IS NOT NULL`).all(user,user))
      queue.run(row.stored_name,1);
    db.prepare("DELETE FROM notifications WHERE actor_id=?").run(user);
    db.prepare("DELETE FROM users WHERE id=?").run(user);
  });
  app.delete("/api/me/security/account",auth,accounts.strict,accounts.confirm,async(req,res)=>{
    if (req.body.confirmation!=="EXCLUIR @"+req.account.username)
      return res.status(400).json({error:"Digite a confirmação completa."});
    if (db.prepare("SELECT 1 FROM spaces WHERE owner_id=? LIMIT 1").get(req.user.id))
      return res.status(409).json({error:"Transfira a propriedade dos espaços antes da exclusão."});
    if (req.account.account_role==="dev" && db.prepare("SELECT COUNT(*) n FROM users WHERE account_role='dev'").get().n<2)
      return res.status(409).json({error:"O último Dev precisa designar outro responsável antes da exclusão."});
    erase.immediate(req.user.id);
    await retry();
    res.sendStatus(204);
  });
}
