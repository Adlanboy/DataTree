const excerptLimit = 160;

export function createMessageReplies(db) {
  const columns = db.prepare("PRAGMA table_info(messages)").all();
  if (!columns.some((column) => column.name === "reply_to_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_reply_to ON messages(reply_to_id) WHERE reply_to_id IS NOT NULL");
  const reference = db.prepare(`SELECT id,sender_id,chat_open_body(id,sender_id,receiver_id,created_at,body_sealed) AS text FROM messages WHERE id=? AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>?)
    AND NOT EXISTS (SELECT 1 FROM chat_marks WHERE owner_id=? AND message_id=messages.id AND hidden=1)
    AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
  function find(id, first, second, me=first) {
    const original = reference.get(id, new Date().toISOString(), me, first, second, second, first);
    if (!original) return null;
    const letters = Array.from(original.text.replace(/\s+/g, " ").trim());
    const excerpt = letters.slice(0, excerptLimit).join("") + (letters.length > excerptLimit ? "…" : "") || "Anexo";
    return { id: original.id, senderId: original.sender_id, excerpt };
  }
  function withReply({ reply_to_id, ...message }, me) {
    const replyTo = reply_to_id ? find(reply_to_id, message.sender_id, message.receiver_id,me) : null;
    return replyTo ? { ...message, replyTo } : message;
  }
  return { find, withReply };
}
