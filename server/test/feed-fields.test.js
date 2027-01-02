import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { migrate } from "../src/migrations.js";
import { protectCollections, protectFilters } from "../src/security/feed-fields.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";
import { commentVisibility, foldTerm } from "../src/feed-schema.js";

const secret = () => randomBytes(32).toString("hex");

test("migração 7 preserva filtros e coleções, retoma lotes e rotaciona a chave sem revelar nomes", t => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE feed_filters(user_id TEXT,term TEXT,PRIMARY KEY(user_id,term));
    CREATE TABLE bookmark_collections(owner_id TEXT,id TEXT,name TEXT,name_key TEXT,
      PRIMARY KEY(owner_id,id),UNIQUE(owner_id,name_key));
    CREATE TABLE membership(owner_id TEXT,id TEXT,FOREIGN KEY(owner_id,id) REFERENCES bookmark_collections(owner_id,id));
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<130)
      INSERT INTO users SELECT 'u'||i FROM ids;
    INSERT INTO feed_filters SELECT id,'privado '||id FROM users;
    INSERT INTO bookmark_collections SELECT id,'c','Férias '||id,'ferias '||id FROM users;
    INSERT INTO membership SELECT owner_id,id FROM bookmark_collections;
    INSERT INTO bookmark_collections VALUES ('u1','a','Árvore','arvore');`);
  migrate(db);
  const old = secret(), next = secret();
  const fields = vault(old);
  // Force an interruption at the first row of batch two.
  const interrupt = () => {
    let count = 0;
    return { ...fields, seal(...args) {
      if (++count === 65) throw Error("interrupção");
      return fields.seal(...args);
    }};
  };
  assert.throws(() => protectFilters(db, interrupt()), /interrupção/);
  assert.throws(() => protectCollections(db, interrupt()), /interrupção/);
  assert.equal(db.prepare("SELECT count(*) FROM feed_filters").pluck().get(), 64);
  assert.equal(db.prepare("SELECT count(*) FROM bookmark_collections WHERE sealed IS NOT NULL").pluck().get(), 64);
  migrate(db);
  const filters = protectFilters(db, fields);
  const collections = protectCollections(db, fields);
  assert.equal(db.prepare("SELECT count(*) FROM membership").pluck().get(), 130);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.deepEqual(collections.list("u1"), [{id:"a",name:"Árvore"}, {id:"c",name:"Férias u1"}]);
  assert.deepEqual(filters.read("u130"), ["privado u130"]);
  assert.ok(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='legacy_feed_filters'").get());
  assert.ok(!db.prepare("SELECT 1 FROM bookmark_collections WHERE name<>'' OR name_key LIKE 'ferias%'").get());
  assert.equal(rotateFields(db, old, next), 261);
  assert.throws(() => collections.list("u1"));
  assert.throws(() => filters.read("u1"));
  const after = protectCollections(db, vault(next)), terms = protectFilters(db, vault(next));
  assert.deepEqual(after.list("u130"), [{id:"c",name:"Férias u130"}]);
  assert.deepEqual(terms.read("u1"), ["privado u1"]);
  db.exec(`UPDATE feed_filters SET sealed=(SELECT sealed FROM feed_filters WHERE user_id='u2') WHERE user_id='u1';
    UPDATE bookmark_collections SET sealed=(SELECT sealed FROM bookmark_collections WHERE owner_id='u1' AND id='a')
      WHERE owner_id='u1' AND id='c';`);
  assert.throws(() => terms.read("u1"));
  assert.throws(() => after.list("u1"));
});

test("a consulta de comentários abre os filtros uma vez e falha se houver adulteração", t => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES ('reader');
    CREATE TABLE message_blocks(blocker_id TEXT,blocked_id TEXT);
    CREATE TABLE feed_restrictions(owner_id TEXT,target_id TEXT);
    CREATE TABLE posts(id TEXT,author_id TEXT);
    CREATE TABLE comments(user_id TEXT,post_id TEXT,text TEXT);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<100)
      INSERT INTO comments SELECT 'author','post',CASE WHEN i%2 THEN 'Café' ELSE 'Chá' END FROM ids;`);
  migrate(db);
  db.function("feed_fold", { deterministic: true }, foldTerm);
  const fields = vault(secret());
  let opened = 0;
  const filters = protectFilters(db, { ...fields, open(...args) { opened++; return fields.open(...args); } });
  const count = db.prepare("SELECT count(*) FROM comments c WHERE " + commentVisibility("c")).pluck();
  assert.equal(count.get({viewer:"reader"}), 100);
  assert.equal(opened, 0);
  filters.replace("reader", ["cafe"]);
  assert.equal(count.get({viewer:"reader"}), 50);
  assert.equal(opened, 1);
  db.exec("UPDATE feed_filters SET sealed='alterado'");
  assert.throws(() => count.get({viewer:"reader"}));
});
