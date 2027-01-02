// Public catalog search uses the original columns. Member discussions, tasks,
// ballots and subscriber posts are opened only by the authorized space routes.
export const spaceContext = row => JSON.stringify([
  "space-entry-v1", row.space_id, row.id, row.author_id, row.kind, row.created_at,
]);

export function protectSpaceContent(db, fields) {
  const restricted = new Set(["message","task","poll","premium"]);
  function pack(row, body, options) {
    if (!restricted.has(row.kind)) return {body, options, sealed:null};
    return {body:"", options:null, sealed:fields.seal(JSON.stringify({body,options}),spaceContext(row))};
  }
  function open(row) {
    if (!restricted.has(row.kind)) return {body:row.body, options:row.options};
    return JSON.parse(fields.open(row.content_sealed,spaceContext(row)));
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_space_content'").get()) {
    const read = db.prepare(`SELECT * FROM space_entries INDEXED BY pending_space_content
      WHERE kind IN ('message','task','poll','premium') AND content_sealed IS NULL LIMIT 64`);
    const save = db.prepare("UPDATE space_entries SET body='',options=NULL,content_sealed=? WHERE id=?");
    const batch = db.transaction(() => {
      const rows=read.all();
      for (const row of rows) save.run(pack(row,row.body,row.options).sealed,row.id);
      return rows.length;
    });
    while (batch.immediate()===64) { /* resume from the partial index on restart */ }
    db.exec("DROP INDEX pending_space_content");
  }
  return {pack,open};
}
