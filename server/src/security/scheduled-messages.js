// Changing the time, recipient or idempotency key also invalidates the envelope.
export const scheduleContext = row => JSON.stringify([
  "chat-schedule-v1", row.sender_id, row.receiver_id, row.id, row.send_at, row.client_key,
]);

export function protectSchedule(db, fields) {
  const seal = (row, text) => fields.seal(text, scheduleContext(row));
  const legacy = db.prepare(`SELECT rowid AS rid,* FROM chat_schedule
    WHERE sealed IS NULL AND rowid>=? ORDER BY rowid LIMIT 64`).safeIntegers();
  const save = db.prepare("UPDATE chat_schedule SET sealed=?,text='' WHERE rowid=?");
  const batch = db.transaction(cursor => {
    const rows = legacy.all(cursor);
    for (const row of rows) save.run(seal(row, row.text), row.rid);
    if (rows.length < 64 || rows.at(-1).rid === (1n << 63n) - 1n) return null;
    return rows.at(-1).rid + 1n;
  });
  let cursor = -(1n << 63n);
  while (cursor !== null) cursor = batch.immediate(cursor);
  return {
    seal,
    read(row) {
      try { return fields.open(row.sealed, scheduleContext(row)); }
      catch { return null; } // Never fall back to an unauthenticated legacy field.
    },
  };
}
