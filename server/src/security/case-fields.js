// Keep the original columns empty on disk. Context separates accounts and case types.
export const appealContext = row => JSON.stringify(["appeal-v1",row.id,row.user_id]);
export const reportContext = row => JSON.stringify(["chat-report-v1",row.id,row.message_id]);

export const postReportContext = row => JSON.stringify(["post-report-v1",row.post_id,row.reporter_id,row.created_at,row.category]);
export const commentReportContext = row => JSON.stringify(["comment-report-v1",row.comment_id,row.reporter_id,row.created_at,row.category]);
const contexts={appeals:appealContext,chat_reports:reportContext,post_reports:postReportContext,comment_reports:commentReportContext};

export function protectCases(db,vault,table) {
  const appeal=table==="appeals";
  const chat=table==="chat_reports";
  if (!Object.hasOwn(contexts,table)) throw new Error("Tabela de revisão inválida.");
  const context=contexts[table];
  const seal=(row,data)=>vault.seal(JSON.stringify(data),context(row));
  const open=row=>JSON.parse(vault.open(row.sealed,context(row)));
  // Report tables may first be installed after the numbered account migrations.
  if (!db.prepare("PRAGMA table_info("+table+")").all().some(c=>c.name==="sealed"))
    db.exec("ALTER TABLE "+table+" ADD COLUMN sealed TEXT");
  const read=db.prepare("SELECT rowid AS rid,* FROM "+table+
    " WHERE sealed IS NULL"+(chat?" AND reviewed_at IS NULL":"")+" AND rowid>=? ORDER BY rowid LIMIT 64").safeIntegers();
  const excerpt=chat?"excerpt":"content_snapshot";
  const update=db.prepare("UPDATE "+table+" SET sealed=?,"+
    (appeal?"message='',decision=NULL":"details='',"+excerpt+"=NULL")+" WHERE rowid=?");
  const batch=db.transaction(cursor=>{
    const rows=read.all(cursor);
    for (const row of rows) {
      const data=appeal ? {message:row.message,decision:row.decision} : {details:row.details,excerpt:row[excerpt]};
      update.run(seal(row,data),row.rid);
    }
    const last=rows.at(-1)?.rid;
    return rows.length===64 && last<(1n<<63n)-1n ? last+1n : null;
  });
  let cursor=-(1n<<63n);
  while(cursor!==null) cursor=batch.immediate(cursor);
  return {open,seal};
}
