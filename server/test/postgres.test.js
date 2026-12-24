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
  const verifyTarget = path.join(tmp,"verify.sql");
  assert.deepEqual(await exportBackup(backup,verifyTarget,{verifyOnly:true}),result);
  const verify = fs.readFileSync(verifyTarget,"utf8");
  assert.match(verify,/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
  assert.doesNotMatch(verify,/\b(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|setval|nextval)\b/i);
  assert.ok(!verify.includes(Buffer.from(name).toString("hex")));
  await assert.rejects(exportBackup(backup,target),/EEXIST/);
  await assert.rejects(exportBackup(backup,path.join(backup,"copy.sql")),/fora do projeto/);
  fs.writeFileSync(path.join(backup,"uploads","unexpected"),"");
  await assert.rejects(exportBackup(backup,path.join(tmp,"second.sql")),/não confere/);
  if (process.env.DATATREE_PGLITE_MODULE) {
    const { PGlite } = await import(process.env.DATATREE_PGLITE_MODULE);
    const pg = new PGlite();
    try {
      await pg.exec(sql);
      await pg.exec(verify);
      const { rows } = await pg.query(`SELECT u.rowid::text AS original, u.name, u.latitude,encode(u.image,'hex') AS image
        FROM datatree_import.users u JOIN datatree_import.files f ON u.id=f.owner`);
      assert.deepEqual(rows,[{original:"9007199254740993",name,latitude:-5.8,image:"00ff"}]);
      await assert.rejects(pg.exec("INSERT INTO datatree_import.files VALUES(2,'none',5)"));
    } finally { await pg.close(); }
  }
});

test("homologação preserva AUTOINCREMENT após exclusão e rejeita sequências ambíguas",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
    INSERT INTO users VALUES(1,'a'),(9007199254740993,'b');
    DELETE FROM users WHERE id>1;
    CREATE TABLE emptied(id INTEGER PRIMARY KEY AUTOINCREMENT);
    INSERT INTO emptied VALUES(7);
    DELETE FROM emptied;
    CREATE TABLE stale(id INTEGER PRIMARY KEY AUTOINCREMENT);
    INSERT INTO stale VALUES(12);
    UPDATE sqlite_sequence SET seq=2 WHERE name='stale';`);
  let sql="", verify="";
  exportSql(db,part=>sql+=part);
  exportSql(db,part=>verify+=part,{verifyOnly:true});
  assert.match(sql,/"users"','id'\),9007199254740993,true/);
  assert.match(sql,/"emptied"','id'\),7,true/);
  assert.match(sql,/"stale"','id'\),12,true/);
  assert.doesNotMatch(sql,/sqlite_sequence/);
  db.exec("UPDATE sqlite_sequence SET seq='invalid' WHERE name='users'");
  assert.throws(()=>exportSql(db,()=>{}),/Sequência SQLite inválida/);
  db.exec("UPDATE sqlite_sequence SET seq=1 WHERE name='users'; INSERT INTO sqlite_sequence VALUES('users',1)");
  assert.throws(()=>exportSql(db,()=>{}),/Sequência SQLite inválida/);
  if (!process.env.DATATREE_PGLITE_MODULE) return;
  const {PGlite}=await import(process.env.DATATREE_PGLITE_MODULE);
  const pg=new PGlite();
  try {
    await pg.exec(sql);
    await pg.exec(verify);
    for (const [name,next] of [["users","9007199254740994"],["emptied","8"],["stale","13"]]) {
      const result=await pg.query(`INSERT INTO datatree_import.${name} DEFAULT VALUES RETURNING id::text`);
      assert.equal(result.rows[0].id,next);
    }
  } finally {await pg.close();}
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

test("homologação confere conteúdo por chave sem confundir nulos, valores vazios ou ordem física",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(team TEXT COLLATE NOCASE, id INTEGER, name TEXT, value REAL, blob BLOB,
      PRIMARY KEY(team DESC,id DESC)) WITHOUT ROWID;
    INSERT INTO users VALUES('a',-2,NULL,0,x''),('B',1,'',1.5,NULL),('a',3,'🌳:-',-0.125,x'0001');`);
  let sql="";
  exportSql(db,part=>sql+=part);
  assert.match(sql,/ORDER BY convert_to\(t\."team",'UTF8'\), t\."id"/);
  const changed=sql.replace(",-2,NULL,",",-2,convert_from(decode('','hex'),'UTF8'),");
  assert.notEqual(sql,changed);
  if (!process.env.DATATREE_PGLITE_MODULE) return;
  const {PGlite}=await import(process.env.DATATREE_PGLITE_MODULE);
  const pg=new PGlite();
  try {
    await assert.rejects(pg.exec(changed),/Conteúdo divergente/);
    await pg.exec("ROLLBACK;");
    await pg.exec(sql);
    const result=await pg.query("SELECT name, value, encode(blob,'hex') AS blob FROM datatree_import.users ORDER BY id");
    assert.deepEqual(result.rows,[
      {name:null,value:0,blob:""}, {name:"",value:1.5,blob:null}, {name:"🌳:-",value:-0.125,blob:"0001"}
    ]);
  } finally {await pg.close();}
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
        let verify = "";
        exportSql(db,part=>verify+=part,{verifyOnly:true});
        await pg.exec(verify);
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
  let verify="";
  exportSql(db,part=>verify+=part,{verifyOnly:true});
  assert.match(verify,/Valores padrão divergentes/);
  assert.doesNotMatch(verify,/EXECUTE/i);
  assert.ok(!verify.includes(Buffer.from("d'água").toString("hex")));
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
    await pg.exec(verify);
    const first=await pg.query("INSERT INTO datatree_import.users(rowid,id) VALUES(1,'a') RETURNING label, amount, active::int");
    assert.deepEqual(first.rows,[{label:"d'água",amount:-1.25,active:0}]);
    await pg.exec("BEGIN; UPDATE datatree_import.users SET active=1;");
    await assert.rejects(pg.exec("INSERT INTO datatree_import.users(rowid,id) VALUES(2,'b')"),e=>e.code==="23505");
    await pg.exec("ROLLBACK;");
    assert.deepEqual((await pg.query("SELECT active::int FROM datatree_import.users")).rows,[{active:0}]);
  } finally { await pg.close(); }
});

test("conferência detecta troca de índices, unicidade e valores padrão sem avaliar expressões",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, active INTEGER DEFAULT 1,
      label TEXT DEFAULT 'Olá', empty TEXT DEFAULT '', low INTEGER DEFAULT -9223372036854775808,
      measurement REAL DEFAULT 0.00000001, fraction REAL DEFAULT -1.125);
    CREATE UNIQUE INDEX active_list ON users(active DESC,login) WHERE active=1 AND login IS NOT NULL;
    CREATE TABLE linked(user_id INTEGER REFERENCES users ON DELETE CASCADE);`);
  let sql="",verify="";
  exportSql(db,part=>sql+=part);
  exportSql(db,part=>verify+=part,{verifyOnly:true});
  assert.match(verify,/Índices divergentes/);
  assert.match(verify,/atthasdef/);
  if (!process.env.DATATREE_PGLITE_MODULE) return;
  const {PGlite}=await import(process.env.DATATREE_PGLITE_MODULE);
  const pg=new PGlite();
  try {
    await pg.exec(sql);
    await pg.exec(verify);
    const rejects=async (change,reason=/Índices divergentes/)=>{
      await pg.exec(change);
      await assert.rejects(pg.exec(verify),reason);
      await pg.exec("ROLLBACK;");
    };
    const drop="DROP INDEX datatree_import.active_list;";
    const replace="CREATE UNIQUE INDEX active_list ON datatree_import.users(active DESC NULLS LAST,login ASC NULLS FIRST) WHERE active=1 AND login IS NOT NULL;";
    await rejects(drop);
    await rejects(replace.replace("active=1","active=0"));
    await rejects(drop+replace.replace("DESC","ASC"));
    await rejects(drop+replace.replace("UNIQUE ",""));
    await pg.exec(drop+replace);
    await pg.exec(verify);
    const change="ALTER TABLE datatree_import.users ALTER COLUMN ";
    await rejects(change+"active SET DEFAULT 0;",/Valores padrão divergentes/);
    await rejects(change+"active SET DEFAULT (1/0);",/Valores padrão divergentes/);
    await rejects(change+"active DROP DEFAULT;",/Colunas divergentes/);
    await pg.exec("ALTER TABLE datatree_import.users ALTER COLUMN active SET DEFAULT 1;");
    await pg.exec(verify);
    await rejects(change+"fraction SET DEFAULT -1.126;",/Valores padrão divergentes/);
    await pg.exec(change+"fraction SET DEFAULT -1.125;");
    await pg.exec(verify);
    await rejects(change+"label SET DEFAULT convert_from(decode('41','hex'),'UTF8');",/Valores padrão divergentes/);
    await pg.exec(change+"label SET DEFAULT convert_from(decode('4f6cc3a1','hex'),'UTF8');");
    await pg.exec(verify);
    await rejects("ALTER TABLE datatree_import.linked DROP CONSTRAINT linked_user_id_fkey;",/Referências divergentes/);
    await rejects("ALTER TABLE datatree_import.linked ADD FOREIGN KEY (user_id) REFERENCES datatree_import.users;",/Referências divergentes/);
    await pg.exec(`ALTER TABLE datatree_import.linked DROP CONSTRAINT linked_user_id_fkey,
      ADD FOREIGN KEY (user_id) REFERENCES datatree_import.users ON DELETE CASCADE;`);
    await pg.exec(verify);
    await rejects("ALTER TABLE datatree_import.users DROP CONSTRAINT users_login_key;");
  } finally { await pg.close(); }
});

test("homologação limita lotes e preserva a geração de chaves com ou sem alias de rowid",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO users VALUES(9007199254740993,'owner');
    CREATE TABLE events(id TEXT PRIMARY KEY, payload BLOB);
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<257)
      INSERT INTO events SELECT 'n'||i,zeroblob(2) FROM n;
    CREATE TABLE large(id INTEGER PRIMARY KEY DESC, payload BLOB);
    INSERT INTO large VALUES(21,zeroblob(70000)),(22,zeroblob(70000));
    CREATE TABLE links(owner INTEGER, target INTEGER, PRIMARY KEY(owner,target)) WITHOUT ROWID;
    INSERT INTO links VALUES(1,2);`);
  let sql="";
  const stats=exportSql(db,part=>sql+=part);
  assert.equal(stats.rows,261);
  assert.equal(sql.match(/INSERT INTO datatree_import\."events"/g).length,3);
  assert.equal(sql.match(/INSERT INTO datatree_import\."large"/g).length,2);
  assert.equal(sql.match(/GENERATED BY DEFAULT AS IDENTITY/g).length,3);
  assert.match(sql,/"rowid" BIGINT GENERATED ALWAYS AS \("id"\) STORED/);
  assert.match(sql,/pg_get_serial_sequence\('datatree_import\."users"','id'\),9007199254740993,true/);
  assert.match(sql,/pg_get_serial_sequence\('datatree_import\."large"','rowid'\),2,true/);
  assert.match(sql,/count\(\*\) FROM datatree_import\."events"\) <> 257/);
  if (!process.env.DATATREE_PGLITE_MODULE) return;
  const {PGlite}=await import(process.env.DATATREE_PGLITE_MODULE);
  const pg=new PGlite();
  try {
    const missing=sql.replace(/^INSERT INTO datatree_import\."events" .*;$/m,"");
    await assert.rejects(pg.exec(missing),/Contagem divergente/);
    await pg.exec("ROLLBACK;");
    await pg.exec(sql);
    const user=await pg.query("INSERT INTO datatree_import.users(name) VALUES('new') RETURNING id::text,rowid::text");
    assert.deepEqual(user.rows,[{id:"9007199254740994",rowid:"9007199254740994"}]);
    const event=await pg.query("INSERT INTO datatree_import.events(id) VALUES('new') RETURNING rowid::int");
    assert.deepEqual(event.rows,[{rowid:258}]);
    const large=await pg.query("INSERT INTO datatree_import.large(id) VALUES(23) RETURNING rowid::int");
    assert.deepEqual(large.rows,[{rowid:3}]);
  } finally {await pg.close();}
});

test("homologação rejeita UTF-8 inválido, bytes nulos e BLOB armazenado como texto antes do COMMIT",t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec("CREATE TABLE users(name TEXT)");
  for (const value of ["CAST(x'ff' AS TEXT)","CAST(x'610062' AS TEXT)","x'6162'"]) {
    db.exec(`DELETE FROM users; INSERT INTO users VALUES(${value});`);
    let sql="";
    assert.throws(()=>exportSql(db,line=>sql+=line),/Valor incompatível/);
    assert.doesNotMatch(sql,/COMMIT/);
    assert.equal(db.inTransaction,false);
  }
  db.exec("DELETE FROM users; INSERT INTO users VALUES('�'),(NULL),('')");
  let sql="";
  exportSql(db,line=>sql+=line);
  assert.match(sql,/efbfbd/);
});

test("homologação rejeita conversões incompletas antes de escrever SQL e protege as colunas legadas", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE messages(id TEXT PRIMARY KEY,text TEXT,body_sealed TEXT);
    CREATE TABLE space_entries(kind TEXT,body TEXT,options TEXT,content_sealed TEXT);
    INSERT INTO messages VALUES('m','nota privada',NULL);
    INSERT INTO space_entries VALUES('poll','','["opção"]','conteúdo');`);
  let sql="";
  const run=()=>exportSql(db,part=>{sql+=part;});
  assert.throws(run,/proteção de campos.*messages/);
  db.exec("UPDATE messages SET text='',body_sealed='valor'");
  assert.throws(run,/proteção de campos.*space_entries/);
  db.exec("UPDATE space_entries SET options=NULL,content_sealed=NULL");
  assert.throws(run,/proteção de campos/);
  db.exec("UPDATE space_entries SET content_sealed='valor'; CREATE TABLE feed_filters(term TEXT)");
  assert.throws(run,/proteção de campos.*feed_filters/);
  assert.equal(sql,"");
  db.exec(`ALTER TABLE feed_filters RENAME COLUMN term TO sealed;
    INSERT INTO space_entries VALUES('product','Catálogo',NULL,NULL);`);
  run();
  assert.match(sql,/CHECK \(\(text = ''\) IS TRUE\)/);
  assert.match(sql,/options IS NULL AND length\(content_sealed\)>0/);
});
