// This is field protection on the server. OpenPGP envelopes never use this column.
export const messageContext = row => JSON.stringify([
  "chat-message-v1", row.id, row.sender_id, row.receiver_id, row.created_at,
]);

export function protectMessages(db, fields) {
  const seal = (row,text) => text ? fields.seal(text,messageContext(row)) : null;
  const open = row => row.body_sealed == null ? "" : fields.open(row.body_sealed,messageContext(row));
  // A transient partial index holds only the remaining IDs. Most starts do not
  // scan the history. Each committed batch removes its rows from the index.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_message_bodies'").get()) {
    const legacy = db.prepare(`SELECT id,sender_id,receiver_id,created_at,text
      FROM messages INDEXED BY pending_message_bodies WHERE text<>'' AND body_sealed IS NULL LIMIT 64`);
    const update = db.prepare("UPDATE messages SET body_sealed=?, text='' WHERE id=?");
    const batch = db.transaction(() => {
      const rows = legacy.all();
      for (const row of rows) update.run(seal(row,row.text),row.id);
      return rows.length;
    });
    while (batch.immediate()===64) { /* resume after each commit */ }
    db.exec("DROP INDEX pending_message_bodies");
  }

  db.function("chat_open_body",{directOnly:true},(id,sender_id,receiver_id,created_at,body_sealed)=>
    open({id,sender_id,receiver_id,created_at,body_sealed}));
  // Keep legacy inserts on this application connection protected in the same
  // statement. Normal API writes seal before binding the SQL parameters.
  db.function("chat_seal_body",(id,sender_id,receiver_id,created_at,text)=>
    seal({id,sender_id,receiver_id,created_at},text));
  db.exec(`CREATE TRIGGER IF NOT EXISTS refuse_plain_chat_update
    BEFORE UPDATE OF text ON messages WHEN NEW.text<>''
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido da mensagem.'); END;
    CREATE TRIGGER IF NOT EXISTS protect_legacy_chat_insert
    AFTER INSERT ON main.messages WHEN NEW.text<>''
    BEGIN
      UPDATE messages SET text='',body_sealed=chat_seal_body(NEW.id,NEW.sender_id,NEW.receiver_id,NEW.created_at,NEW.text)
        WHERE rowid=NEW.rowid;
    END;`);
  return {seal,open};
}
