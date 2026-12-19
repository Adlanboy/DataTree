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
  assert.deepEqual(result,{tables:2,rows:2,omittedUniqueIndexes:[],indexes:0,omittedIndexes:[],omittedDefaults:[]});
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
    assert.ok(stats.indexes > 20);
    assert.deepEqual(stats.omittedUniqueIndexes,[]);
    assert.deepEqual(stats.omittedIndexes,[]);
    assert.deepEqual(stats.omittedDefaults,[]);
    assert.match(sql,/INDEX "idx_users_nearby".*WHERE "public_profile" = 1 AND "show_on_map" = 1/);
    assert.match(sql,/CREATE UNIQUE INDEX "appeal_open".*WHERE "reviewed_at" IS NULL/);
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

test("homologação traduz padrões literais e índices ordenados e omite expressões SQLite",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY, label TEXT DEFAULT 'd''água',
    amount REAL DEFAULT -1.25, active INTEGER DEFAULT 0, pending TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX active_list ON users(active DESC,label) WHERE active=0;
    CREATE INDEX expression_list ON users(lower(label));
    CREATE INDEX computed_list ON users(label) WHERE length(label)>0;
    CREATE UNIQUE INDEX unique_review ON users(label) WHERE pending IS NULL;
    CREATE UNIQUE INDEX ignore_case ON users(label COLLATE NOCASE);`);
  let sql="";
  const report=exportSql(db,part=>sql+=part);
  assert.equal(report.indexes,2);
  assert.deepEqual(report.omittedIndexes,["computed_list","expression_list"]);
  assert.deepEqual(report.omittedUniqueIndexes,["ignore_case"]);
  assert.deepEqual(report.omittedDefaults,["users.pending"]);
  assert.match(sql,/"active" DESC NULLS LAST, "label" ASC NULLS FIRST\) WHERE "active" = 0/);
  assert.doesNotMatch(sql,/CURRENT_TIMESTAMP|length\(|lower\(|NOCASE|água/);
  if(!process.env.DATATREE_PGLITE_MODULE) return;
  const {PGlite}=await import(process.env.DATATREE_PGLITE_MODULE);
  const pg=new PGlite();
  try {
    await pg.exec(sql);
    const first=await pg.query("INSERT INTO datatree_import.users(rowid,id) VALUES(1,'a') RETURNING label, amount, active::int");
    assert.deepEqual(first.rows,[{label:"d'água",amount:-1.25,active:0}]);
    await pg.exec("BEGIN; UPDATE datatree_import.users SET active=1;");
    await assert.rejects(pg.exec("INSERT INTO datatree_import.users(rowid,id) VALUES(2,'b')"),e=>e.code==="23505");
    await pg.exec("ROLLBACK;");
    assert.deepEqual((await pg.query("SELECT active::int FROM datatree_import.users")).rows,[{active:0}]);
  } finally { await pg.close(); }
});
