export const cardContext = row => JSON.stringify(["profile-card-v1", row.user_id]);

// Unpublishing only changes visibility. Keep drafts and published content
// under the same authenticated envelope, including URLs and labels.
export function protectCards(db, fields) {
  const seal = (row, { title, description, theme, links }) =>
    fields.seal(JSON.stringify({title, description, theme, links}), cardContext(row));
  const open = row => JSON.parse(fields.open(row.sealed, cardContext(row)));
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_card_fields'").get()) {
    const read = db.prepare("SELECT * FROM profile_cards INDEXED BY pending_card_fields WHERE sealed IS NULL LIMIT 64");
    const save = db.prepare(`UPDATE profile_cards SET title='',description='',theme='',links='[]',sealed=?
      WHERE user_id=?`);
    const batch = db.transaction(() => {
      const rows = read.all();
      for (const row of rows) save.run(seal(row,{...row, links:JSON.parse(row.links)}),row.user_id);
      return rows.length;
    });
    while (batch.immediate() === 64) { /* restart from remaining rows */ }
    db.exec("DROP INDEX pending_card_fields");
  }
  return { seal, open };
}
