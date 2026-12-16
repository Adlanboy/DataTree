// Keep the original columns empty on disk. Context separates accounts and case types.
export const appealContext = row => JSON.stringify(["appeal-v1",row.id,row.user_id]);
export const reportContext = row => JSON.stringify(["chat-report-v1",row.id,row.message_id]);

export function protectCases(db,vault,table) {
  const appeal=table==="appeals";
  if (!appeal && table!=="chat_reports") throw new Error("Tabela de revisão inválida.");
  const context=appeal ? appealContext : reportContext;
  const seal=(row,data)=>vault.seal(JSON.stringify(data),context(row));
  const open=row=>JSON.parse(vault.open(row.sealed,context(row)));
  // Chat tables may first be installed after the numbered account migrations.
  if (!db.prepare("PRAGMA table_info("+table+")").all().some(c=>c.name==="sealed"))
    db.exec("ALTER TABLE "+table+" ADD COLUMN sealed TEXT");
  const read=db.prepare("SELECT rowid AS rid,* FROM "+table+
    " WHERE sealed IS NULL"+(appeal?"":" AND reviewed_at IS NULL")+" AND rowid>=? ORDER BY rowid LIMIT 64");
  const update=db.prepare("UPDATE "+table+" SET sealed=?,"+
    (appeal?"message='',decision=NULL":"details='',excerpt=NULL")+" WHERE rowid=?");
  const batch=db.transaction(cursor=>{
    const rows=read.all(cursor);
    for (const row of rows) {
      const data=appeal ? {message:row.message,decision:row.decision} : {details:row.details,excerpt:row.excerpt};
      update.run(seal(row,data),row.rid);
    }
    return rows.length===64 ? rows.at(-1).rid+1 : null;
  });
  let cursor=Number.MIN_SAFE_INTEGER;
  while(cursor!==null) cursor=batch.immediate(cursor);
  return {open,seal};
}
