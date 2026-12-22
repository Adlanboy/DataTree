const limit = 20;
const segmenter = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
const fold = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function makeSnippet(text, needle) {
  const start = fold(text).indexOf(needle);
  const end = start + needle.length;
  const chars = [...segmenter.segment(text)].map(({ segment }) => segment);
  let offset = 0, from = 0, to = chars.length;
  for (let i = 0; i < chars.length; i++) {
    offset += fold(chars[i]).length;
    if (offset <= start) from = i + 1;
    if (offset >= end) { to = i + 1; break; }
  }
  const left = Math.max(0, from - 45), right = Math.min(chars.length, to + 65);
  return {
    before: (left ? "…" : "") + chars.slice(left, from).join(""),
    match: chars.slice(from, to).join(""),
    after: chars.slice(to, right).join("") + (right < chars.length ? "…" : ""),
    clipped: left > 0 || right < chars.length,
  };
}

export function installMessageSearch(app, { db, auth, getUser, text, invalid }) {
  db.function("chat_search_text", { deterministic: true }, fold);
  const position = db.prepare(`SELECT rowid AS position FROM messages WHERE id=?
    AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
  const scan = db.prepare(`SELECT rowid AS position,id,sender_id,chat_open_body(id,sender_id,receiver_id,created_at,body_sealed) AS text,created_at
    FROM messages INDEXED BY idx_messages_history_pair
    WHERE sender_id=? AND receiver_id=? AND rowid < ?
    AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>?)
    AND NOT EXISTS (SELECT 1 FROM chat_marks WHERE owner_id=? AND message_id=messages.id AND hidden=1)
    AND body_sealed IS NOT NULL AND instr(chat_search_text(chat_open_body(id,sender_id,receiver_id,created_at,body_sealed)),?)>0 ORDER BY rowid DESC LIMIT ?`);
  app.post("/api/messages/:userId/search", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  }, auth, (req, res) => {
    const me = req.user.id;
    const other = getUser(req.params.userId);
    if (!other) return res.status(404).json({ error: "Usuário não encontrado." });
    const query = fold(text(req.body?.query, "Busca", 96, { required: true }));
    if (Array.from(query).length < 2) throw invalid("Digite pelo menos dois caracteres para buscar.");
    const cursor = req.body?.before;
    let before = Number.MAX_SAFE_INTEGER;
    if (cursor !== undefined) {
      const match = typeof cursor === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(cursor)
        && position.get(cursor, me, other.id, other.id, me);
      if (!match) throw invalid("Página da busca inválida.");
      before = match.position;
    }
    const rows = scan.all(me, other.id, before, new Date().toISOString(),me, query, limit + 1);
    if (me !== other.id) rows.push(...scan.all(other.id, me, before, new Date().toISOString(),me, query, limit + 1));
    rows.sort((a, b) => b.position - a.position);
    const page = rows.slice(0, limit);
    return res.json({
      matches: page.map(({ position: _position, ...row }) => ({ ...row, snippet: makeSnippet(row.text, query) })),
      nextCursor: rows.length > limit ? page.at(-1).id : null,
    });
  });
}
