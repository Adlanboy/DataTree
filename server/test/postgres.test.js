import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import Database from "better-sqlite3";
import { backupInventory, backupFormat } from "../src/pilot-backup-integrity.js";
import { exportSql, exportBackup } from "../src/export-postgres.js";

test("PostgreSQL recebe cópia em transação com rowid, inteiros de 64 bits, chaves e dados binários",async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"dt-pg-"));
  t.after(()=>fs.rmSync(tmp,{force:true,recursive:true}));
  const backup = path.join(tmp,"backup");
  const target = path.join(tmp,"stage.sql");
  fs.mkdirSync(path.join(backup,"uploads"),{recursive:true});
  fs.mkdirSync(path.join(backup,"data"));
  const db = new Database(path.join(backup,"data","datatree.sqlite"));
  const name = "D'Árvore 🌳\n\\fim";
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT UNIQUE, latitude REAL, image BLOB);
    CREATE TABLE files (id TEXT PRIMARY KEY, owner INTEGER REFERENCES users(id) ON DELETE CASCADE);
    CREATE VIRTUAL TABLE dt_search_index USING fts5(content);`);
  db.prepare("INSERT INTO users VALUES (?,?,?,?)").run(9007199254740993n,name,-5.8,Buffer.from([0,255]));
  db.prepare("INSERT INTO files VALUES (?,?)").run("doc",9007199254740993n);
  db.close();
  fs.writeFileSync(path.join(backup,"backup.json"),JSON.stringify({format:backupFormat,files:await backupInventory(backup)}));
  const result = await exportBackup(backup,target);
  assert.deepEqual(result,{tables:2,rows:2,omittedUniqueIndexes:[]});
  if (process.platform !== "win32") assert.equal(fs.statSync(target).mode & 0o777,0o600);
  const sql = fs.readFileSync(target,"utf8");
  assert.match(sql,/^BEGIN;/);
  assert.match(sql,/COMMIT;\n$/);
  assert.match(sql,/9007199254740993/);
  assert.match(sql,/ON DELETE CASCADE/);
  assert.doesNotMatch(sql,/Árvore|dt_search_index/);
  assert.match(sql,/decode\('00ff'/);
  await assert.rejects(exportBackup(backup,target),/EEXIST/);
  await assert.rejects(exportBackup(backup,path.join(backup,"copy.sql")),/fora do projeto/);
  fs.writeFileSync(path.join(backup,"uploads","unexpected"),"");
  await assert.rejects(exportBackup(backup,path.join(tmp,"second.sql")),/não confere/);
  if (process.env.DATATREE_PGLITE_MODULE) {
    const { PGlite } = await import(process.env.DATATREE_PGLITE_MODULE);
    const pg = new PGlite();
    try {
      await pg.exec(sql);
      const { rows } = await pg.query(`SELECT u.rowid::text AS original, u.name, u.latitude,encode(u.image,'hex') AS image
        FROM datatree_import.users u JOIN datatree_import.files f ON u.id=f.owner`);
      assert.deepEqual(rows,[{original:"9007199254740993",name,latitude:-5.8,image:"00ff"}]);
      await assert.rejects(pg.exec("INSERT INTO datatree_import.files VALUES(2,'none',5)"));
    } finally { await pg.close(); }
  }
});

test("exportação recusa tipos desconhecidos e campos incompatíveis",() => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE users(id INTEGER); INSERT INTO users VALUES ('valor');");
    assert.throws(()=>exportSql(db,()=>{}),/Valor incompatível/);
    db.exec("CREATE TABLE invalid_type(v unrecognized)");
    assert.throws(()=>exportSql(db,()=>{}),/Tipo ou coluna/);
  } finally { db.close(); }
});

test("esquema integrado SQLite produz um esquema de homologação sem tabelas FTS",async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"dt-pg-all-"));
  Object.assign(process.env,{DATA_DIR:path.join(root,"data"),UPLOAD_DIR:path.join(root,"uploads"),
    DATATREE_USE_LOCAL_ENV:"false", SEED_DEMO:"false"});
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  const { db } = await import("../src/server.js");
  try {
    let sql = "";
    const stats = exportSql(db,part=>{ sql += part; });
    assert.ok(stats.tables > 30);
    assert.doesNotMatch(sql,/dt_search_index/);
    if (process.env.DATATREE_PGLITE_MODULE) {
      const { PGlite } = await import(process.env.DATATREE_PGLITE_MODULE);
      const pg = new PGlite();
      try {
        await pg.exec(sql);
        const { rows } = await pg.query("SELECT COUNT(*)::int AS n FROM pg_tables WHERE schemaname='datatree_import'");
        assert.equal(rows[0].n,stats.tables);
        t.diagnostic(JSON.stringify(stats));
      } finally { await pg.close(); }
    }
  } finally { db.close(); }
});
