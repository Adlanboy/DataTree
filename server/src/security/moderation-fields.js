// Bind each reason to the immutable parts of the decision. Usernames can change.
export const auditContext = row => JSON.stringify(["moderation-v1",row.id,row.actor_id,
  row.target_id,row.post_id,row.comment_id,row.action,row.created_at]);
export const penaltyContext = row => JSON.stringify(["penalty-v1",row.user_id]);

export function recordDecision(db,fields,{id,actor,target,post=null,comment=null,action,reason,at}) {
  const row={id,actor_id:actor,target_id:target,post_id:post,comment_id:comment,action,created_at:at};
  const sealed=fields.seal(reason,auditContext(row));
  db.prepare(`INSERT INTO moderation_log
    (id,actor_id,target_id,post_id,comment_id,action,reason,created_at,sealed)
    VALUES(@id,@actor_id,@target_id,@post_id,@comment_id,@action,'',@created_at,@sealed)`)
    .run({...row,sealed});
}

export function protectModeration(db,fields) {
  const hasColumn=(table,name)=>db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name=?").get(table,name);
  if (!hasColumn("moderation_log","sealed")) return;
  if (!hasColumn("moderation_log","comment_id")) db.exec("ALTER TABLE moderation_log ADD COLUMN comment_id TEXT");
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_moderation_fields'").get()) {
    const pending=db.prepare("SELECT * FROM moderation_log INDEXED BY pending_moderation_fields WHERE sealed IS NULL LIMIT 64");
    const save=db.prepare("UPDATE moderation_log SET reason='',sealed=? WHERE id=?");
    const batch=db.transaction(()=>{
      const rows=pending.all();
      for (const row of rows) save.run(fields.seal(row.reason,auditContext(row)),row.id);
      return rows.length;
    });
    while (batch.immediate()===64) { /* resume on next start after a failed batch */ }
    db.exec("DROP INDEX pending_moderation_fields");
  }
  const get=db.prepare("SELECT sealed FROM penalty_fields WHERE user_id=?");
  const put=db.prepare(`INSERT INTO penalty_fields(user_id,sealed) VALUES (?,?)
    ON CONFLICT(user_id) DO UPDATE SET sealed=excluded.sealed`);
  const clear=db.prepare("DELETE FROM penalty_fields WHERE user_id=?");
  function set(user_id,reason) {
    if (reason) put.run(user_id,fields.seal(reason,penaltyContext({user_id})));
    else clear.run(user_id);
  }
  // In old backups only the pilot with moderation enabled had this column.
  if (hasColumn("users","penalty_reason")) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS protect_penalty_insert BEFORE INSERT ON users
      WHEN NEW.penalty_reason<>'' BEGIN SELECT RAISE(ABORT,'Use o motivo protegido.'); END;
      CREATE TRIGGER IF NOT EXISTS protect_penalty_update BEFORE UPDATE OF penalty_reason ON users
      WHEN NEW.penalty_reason<>'' BEGIN SELECT RAISE(ABORT,'Use o motivo protegido.'); END;`);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_penalty_fields'").get()) {
      const legacy=db.prepare("SELECT id,penalty_reason FROM users INDEXED BY pending_penalty_fields WHERE penalty_reason<>'' LIMIT 64");
      const blank=db.prepare("UPDATE users SET penalty_reason='' WHERE id=?");
      const batch=db.transaction(()=>{
        const rows=legacy.all();
        for (const row of rows) {
          set(row.id,row.penalty_reason);
          blank.run(row.id);
        }
        return rows.length;
      });
      while (batch.immediate()===64) { /* convert only pending rows */ }
      db.exec("DROP INDEX pending_penalty_fields");
    }
  }
  return {
    set,
    read(user_id) {
      const row=get.get(user_id);
      return row ? fields.open(row.sealed,penaltyContext({user_id})) : "";
    }
  };
}
