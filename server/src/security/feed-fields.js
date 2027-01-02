import { randomUUID } from "node:crypto";

export const filterContext = row => JSON.stringify(["feed-filters-v1", row.user_id]);
export const collectionContext = row => JSON.stringify(["bookmark-collection-v1", row.owner_id, row.id]);

// Match SQLite's BINARY ordering, including accented or non-BMP characters.
const compare = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

export function protectFilters(db, vault) {
  const get = db.prepare("SELECT user_id,sealed FROM feed_filters WHERE user_id=?");
  const remove = db.prepare("DELETE FROM feed_filters WHERE user_id=?");
  const save = db.prepare(`INSERT INTO feed_filters(user_id,sealed) VALUES (?,?)
    ON CONFLICT(user_id) DO UPDATE SET sealed=excluded.sealed`);
  const open = (user, sealed) => vault.open(sealed, filterContext({ user_id: user }));
  const replace = (user, terms) => {
    const sorted = [...new Set(terms)].sort(compare);
    if (sorted.length) save.run(user, vault.seal(JSON.stringify(sorted), filterContext({ user_id: user })));
    else remove.run(user);
    return sorted;
  };
  // One scalar subquery per visibility predicate, never one decryption per post.
  db.function("feed_open_filters", { directOnly: true }, open);

  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='legacy_feed_filters'").get()) {
    const owners = db.prepare("SELECT DISTINCT user_id FROM legacy_feed_filters ORDER BY user_id LIMIT 64");
    const terms = db.prepare("SELECT term FROM legacy_feed_filters WHERE user_id=?").pluck();
    const clear = db.prepare("DELETE FROM legacy_feed_filters WHERE user_id=?");
    const batch = db.transaction(() => {
      const rows = owners.all();
      for (const { user_id } of rows) {
        replace(user_id, terms.all(user_id));
        clear.run(user_id);
      }
      return rows.length;
    });
    while (batch.immediate() === 64) { /* Each committed batch is resumable. */ }
    db.exec("DROP TABLE legacy_feed_filters");
  }
  return {
    replace,
    read(user) {
      const row = get.get(user);
      return row ? JSON.parse(open(user, row.sealed)) : [];
    },
  };
}

export const nameKey = name => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase() || name;
export function protectCollections(db, vault) {
  const seal = (owner, id, name) => vault.seal(name, collectionContext({ owner_id: owner, id }));
  // The old schema requires a unique name_key. Replace it with an opaque ID.
  const legacy = db.prepare(`SELECT rowid AS rid,owner_id,id,name FROM bookmark_collections
    WHERE sealed IS NULL AND rowid>=? ORDER BY rowid LIMIT 64`).safeIntegers();
  const save = db.prepare(`UPDATE bookmark_collections SET name='',name_key=?,sealed=?
    WHERE owner_id=? AND id=?`);
  const batch = db.transaction(cursor => {
    const rows = legacy.all(cursor);
    for (const { owner_id, id, name } of rows) save.run(randomUUID(), seal(owner_id, id, name), owner_id, id);
    if (rows.length < 64 || rows.at(-1).rid === (1n << 63n) - 1n) return null;
    return rows.at(-1).rid + 1n;
  });
  let cursor = -(1n << 63n);
  while (cursor !== null) cursor = batch.immediate(cursor);

  const rows = db.prepare("SELECT owner_id,id,sealed FROM bookmark_collections WHERE owner_id=?");
  // At most 40 per owner. No deterministic name or searchable hash in SQLite.
  const read = owner => rows.all(owner).map(row => {
    const name = vault.open(row.sealed, collectionContext(row));
    return { id: row.id, name, key: nameKey(name) };
  });
  return {
    seal, read,
    list: owner => read(owner).sort((a,b) => compare(a.key,b.key) || compare(a.id,b.id))
      .map(({ id, name }) => ({ id, name })),
  };
}
