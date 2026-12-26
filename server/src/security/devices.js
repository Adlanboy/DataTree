// Bind each description to its purpose, account and session or event.
// Use ordinary TEXT columns so the offline PostgreSQL export remains portable.
export function protectDevices(db, vault) {
  const session=(user,id,label)=>vault.seal(label,JSON.stringify(['session',user,id]));
  const event=(user,action,at,label)=>vault.seal(label,JSON.stringify(['event',user,action,at]));
  const read=(value,context)=>{
    try { return vault.open(value,JSON.stringify(context)); }
    catch { return 'Identificação indisponível'; }
  };
  // Short transactions. A failed upgrade can resume at the next unconverted row.
  const upgrade=(table,convert)=>{
    const batch=db.prepare('SELECT rowid AS rid,* FROM '+table+' WHERE device_protected=0 LIMIT 256');
    const write=db.prepare('UPDATE '+table+' SET device=?,device_protected=1 WHERE rowid=? AND device_protected=0');
    const sealBatch=db.transaction(()=>{
      const rows=batch.all();
      for(const row of rows) write.run(convert(row),row.rid);
      return rows.length;
    });
    while(sealBatch.immediate()===256) { /* more rows */ }
  };
  upgrade('sessions',row=>session(row.user_id,row.id,row.device));
  upgrade('security_events',row=>event(row.user_id,row.action,row.at,row.device));
  return {
    session,event,
    openSession:(user,row)=>read(row.device,['session',user,row.id]),
    openEvent:(user,row)=>read(row.device,['event',user,row.action,row.at])
  };
}
