// Offline integration. This script never uses a configured server or DATABASE_URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exportSql } from "../src/export-postgres.js";

if (process.platform !== "linux" || !process.env.DATATREE_PG_BIN)
  throw Error("Use Linux e informe DATATREE_PG_BIN com os utilitários do PostgreSQL.");
const binaries = resolve(process.env.DATATREE_PG_BIN);
const root = mkdtempSync(join(tmpdir(),"dt-pg-"));
const directory = join(root,"cluster");
const env = { PATH:process.env.PATH, LANG:"C", LC_ALL:"C", HOME:root,
  ...(process.env.LD_LIBRARY_PATH && {LD_LIBRARY_PATH:process.env.LD_LIBRARY_PATH}) };
const run = (name, args, input) => execFileSync(join(binaries,name),args,{
  cwd:root,env,input,encoding:"utf8",timeout:60000,
});
const query = input => run("psql",["-X","-qAt","-w","-v","ON_ERROR_STOP=1","-h",root,"-d","postgres"],input).trim();
let started=false;
try {
  if (!/^\/[a-zA-Z0-9_./-]+$/.test(root) || root.length>80) throw Error("Diretório de teste incompatível.");
  // Do not inherit production flags, identities, keys or storage paths.
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env,env,{DATA_DIR:join(root,"source"),UPLOAD_DIR:join(root,"files"),
    JWT_SECRET:randomBytes(32).toString("hex"),SEED_DEMO:"false",NODE_ENV:"test",DATATREE_USE_LOCAL_ENV:"false"});
  const {db,closeEvents}=await import("../src/server.js");
  let sql="", stats;
  try {
    const insert=db.prepare("INSERT INTO users(id,name,username,email,password_hash,created_at) VALUES(?,?,?,?,?,?)");
    for (const id of ["owner","viewer"]) insert.run(id,"Árvore "+id,id,id+"@example.org",randomBytes(32).toString("hex"),new Date().toISOString());
    db.prepare("INSERT INTO follows VALUES(?,?,?)").run("viewer","owner",new Date().toISOString());
    stats=exportSql(db,line=>{sql+=line;});
  } finally {closeEvents();db.close();}
  assert.deepEqual(stats.omittedUniqueIndexes,[]);
  run("initdb",["-D",directory,"--encoding=UTF8","--locale=C","--auth-local=peer","--auth-host=reject"]);
  appendFileSync(join(directory,"postgresql.conf"),"\nlisten_addresses = ''\nunix_socket_directories = '"+root+"'\n");
  run("pg_ctl",["-D",directory,"-w","-l",join(root,"postgres.log"),"start"]);
  started=true;
  query(sql);
  const tableCount=Number(query("SELECT count(*) FROM pg_tables WHERE schemaname='datatree_import';"));
  assert.equal(tableCount,stats.tables);
  const schema="SET search_path TO datatree_import, pg_catalog;\n";
  assert.equal(query(schema+"SELECT name,role FROM users WHERE id='owner';"),"Árvore owner|Usuário");
  assert.equal(query(schema+`
    BEGIN;
    DELETE FROM users WHERE id='owner';
    SELECT count(*) FROM follows;
    ROLLBACK;
    SELECT count(*) FROM follows;
  `),"0\n1");
  assert.equal(query(schema+`
    BEGIN;
    INSERT INTO appeals(rowid,id,user_id,message,created_at) VALUES(1,'a','owner','',42);
    DO $$ BEGIN
      INSERT INTO appeals(rowid,id,user_id,message,created_at) VALUES(2,'b','owner','',43);
      RAISE EXCEPTION 'unicidade parcial ausente';
    EXCEPTION WHEN unique_violation THEN NULL;
    END $$;
    UPDATE appeals SET reviewed_at=44 WHERE id='a';
    INSERT INTO appeals(rowid,id,user_id,message,created_at) VALUES(2,'b','owner','',45);
    SELECT count(*) FROM appeals;
    ROLLBACK;
    SELECT count(*) FROM appeals;`),"2\n0");
  console.log(JSON.stringify({postgres:query("SHOW server_version;"),...stats,rollback:true}));
} finally {
  if (started) run("pg_ctl",["-D",directory,"-w","-m","fast","stop"]);
  rmSync(root,{recursive:true,force:true});
}
