import { postVisibility, unblocked } from "./feed-schema.js";
const groups = [
  { table: "users", kind: "person", title: (p) => `${p}name || ' ' || ${p}username`,
    body: (p) => `coalesce(${p}role,'') || ' ' || coalesce(${p}city,'')`, columns: "name,username,role,city" },
  { table: "posts", kind: "post", title: () => "''",
    body: (p) => `coalesce(${p}content,'')`, columns: "content" },
];

function installIndex(db) {
  db.transaction(() => {
    const backfill = !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='dt_search_index'").get();
    db.exec(`
      CREATE TABLE IF NOT EXISTS dt_search_keys (
        seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL,
        UNIQUE(kind, entity_id)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS dt_search_index
        USING fts5(title, body, tokenize='unicode61 remove_diacritics 2', prefix='2 3');
    `);
    if (backfill) db.exec("DELETE FROM dt_search_keys");
    for (const g of groups) {
      const key = (entity) => `(SELECT seq FROM dt_search_keys WHERE kind='${g.kind}' AND entity_id=${entity})`;
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS dt_search_${g.kind}_insert AFTER INSERT ON ${g.table} BEGIN
          INSERT INTO dt_search_keys(kind,entity_id) VALUES ('${g.kind}',new.id);
          INSERT INTO dt_search_index(rowid,title,body)
            VALUES (${key("new.id")},${g.title("new.")},${g.body("new.")});
        END;
        CREATE TRIGGER IF NOT EXISTS dt_search_${g.kind}_update AFTER UPDATE OF ${g.columns} ON ${g.table}
          WHEN ${g.title("old.")} IS NOT ${g.title("new.")} OR ${g.body("old.")} IS NOT ${g.body("new.")} BEGIN
          UPDATE dt_search_index SET title=${g.title("new.")},body=${g.body("new.")} WHERE rowid=${key("new.id")};
        END;
        CREATE TRIGGER IF NOT EXISTS dt_search_${g.kind}_delete AFTER DELETE ON ${g.table} BEGIN
          DELETE FROM dt_search_index WHERE rowid=${key("old.id")};
          DELETE FROM dt_search_keys WHERE kind='${g.kind}' AND entity_id=old.id;
        END;
      `);
      if (backfill) db.exec(`
        INSERT INTO dt_search_keys(kind,entity_id) SELECT '${g.kind}',id FROM ${g.table};
        INSERT INTO dt_search_index(rowid,title,body)
          SELECT k.seq,${g.title("src.")},${g.body("src.")}
          FROM dt_search_keys k JOIN ${g.table} src ON src.id=k.entity_id WHERE k.kind='${g.kind}';
      `);
    }
  })();
}

function expression(query) {
  const words = query.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) || [];
  if (words.join("").length < 2) return "";
  return words.slice(0, 8).map((word) => `"${word}"*`).join(" AND ");
}

export function installSearch(app, { db, auth, invalid }) {
  installIndex(db);
  const maxGroup = 12;
  const people = db.prepare(`
    SELECT u.id,u.name,u.username,u.role FROM dt_search_index
    JOIN dt_search_keys k ON k.seq=dt_search_index.rowid AND k.kind='person'
    JOIN users u ON u.id=k.entity_id
    WHERE dt_search_index MATCH @term AND (u.public_profile=1 OR u.id=@viewer) AND ${unblocked("u.id")}
      AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)
    ORDER BY bm25(dt_search_index,4.0,1.0),u.username LIMIT ${maxGroup}
  `);
  const posts = db.prepare(`
    SELECT p.id,p.content,u.name AS author,u.username FROM dt_search_index
    JOIN dt_search_keys k ON k.seq=dt_search_index.rowid AND k.kind='post'
    JOIN posts p ON p.id=k.entity_id
    JOIN users u ON u.id=p.author_id
    LEFT JOIN files f ON f.id=p.file_id
    WHERE dt_search_index MATCH @term AND ${postVisibility}
      AND p.story_until IS NULL AND p.sensitive=0 AND (p.publish_at IS NULL OR p.publish_at<=@now)
      AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)
      AND (CASE WHEN f.mime_type LIKE 'video/%'
        AND (f.owner_id=@viewer OR f.visibility='public' OR (f.visibility='followers' AND EXISTS
          (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=f.owner_id)))
        THEN 'video' ELSE 'post' END)=@kind
    ORDER BY bm25(dt_search_index),p.created_at DESC,p.id DESC LIMIT ${maxGroup}
  `);
  const preview = (row) => {
    const excerpt = row.content.slice(0, 180);
    return { id: row.id, author: row.author, username: row.username,
      excerpt: row.content.length > excerpt.length ? `${excerpt.trimEnd()}…` : excerpt };
  };
  app.get("/api/search", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const q = req.query.q ?? "";
    if (typeof q !== "string" || q.length > 100) throw invalid("Busque usando até 100 caracteres.");
    const term = expression(q);
    if (!term) return res.json({ people: [], posts: [], videos: [] });
    const args = { term, viewer: req.user.id, now: new Date().toISOString() };
    res.json({
      people: people.all(args),
      posts: posts.all({ ...args, kind: "post" }).map(preview),
      videos: posts.all({ ...args, kind: "video" }).map(preview),
    });
  });
}
