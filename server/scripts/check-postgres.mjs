// Offline integration. This script never uses a configured server or DATABASE_URL.
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { vault } from "../src/security/vault.js";
import { recordDecision, protectModeration } from "../src/security/moderation-fields.js";
import { protectResumes } from "../src/security/resume-fields.js";
import { protectCards } from "../src/security/card-fields.js";
import { exportSql } from "../src/export-postgres.js";

if (process.platform !== "linux" || !process.env.DATATREE_PG_BIN)
  throw Error("Use Linux e informe DATATREE_PG_BIN com os utilitários do PostgreSQL.");
const binaries = resolve(process.env.DATATREE_PG_BIN);
const root = mkdtempSync(join(tmpdir(),"dt-pg-"));
const directory = join(root,"cluster");
const env = { PATH:process.env.PATH, LANG:"C", LC_ALL:"C", HOME:root,
  ...(process.env.LD_LIBRARY_PATH && {LD_LIBRARY_PATH:process.env.LD_LIBRARY_PATH}) };
const run = (name, args, input) => execFileSync(join(binaries,name),args,{
  cwd:root,env,input,encoding:"utf8",timeout:60000,stdio:"pipe",
});
const options = ["-X","-qAt","-w","-v","ON_ERROR_STOP=1","-h",root,"-d","postgres"];
const query = input => run("psql",options,input).trim();
const parallelQuery = async sql => (await promisify(execFile)(join(binaries,"psql"),[...options,"-c",sql],
  {cwd:root,env,timeout:30000})).stdout.trim();
let started=false;
try {
  if (!/^\/[a-zA-Z0-9_./-]+$/.test(root) || root.length>80) throw Error("Diretório de teste incompatível.");
  // Do not inherit production flags, identities, keys or storage paths.
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env,env,{DATA_DIR:join(root,"source"),UPLOAD_DIR:join(root,"files"),
    JWT_SECRET:randomBytes(32).toString("hex"),SEED_DEMO:"false",NODE_ENV:"test",DATATREE_USE_LOCAL_ENV:"false"});
  const {db,closeEvents}=await import("../src/server.js");
  let sql="", verify="", stats, encrypted, card, resume;
  try {
    const insert=db.prepare("INSERT INTO users(id,name,username,email,password_hash,created_at) VALUES(?,?,?,?,?,?)");
    for (const id of ["owner","viewer"]) insert.run(id,"Árvore "+id,id,id+"@example.org",randomBytes(32).toString("hex"),new Date().toISOString());
    const fields=vault(process.env.JWT_SECRET);
    recordDecision(db,fields,{id:"review",actor:"viewer",target:"owner",action:"ban",reason:"Teste privado",at:"2026-12-20"});
    protectModeration(db,fields).set("owner","Teste privado");
    card=protectCards(db,vault(process.env.JWT_SECRET)).seal({user_id:"owner"},
      {title:"Título privado", description:"",theme:"grafite",links:[]});
    db.prepare("INSERT INTO profile_cards(user_id,title,description,theme,links,sealed) VALUES('owner','','','','[]',?)").run(card);
    resume=protectResumes(db,vault(process.env.JWT_SECRET)).seal("owner",{skills:"Competências"});
    db.prepare("INSERT INTO profile_identity(user_id,resume,policy,sealed) VALUES('owner','{}','{}',?)").run(resume);
    db.prepare("INSERT INTO follows VALUES(?,?,?)").run("viewer","owner",new Date().toISOString());
    db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<2048)
      INSERT INTO root_usage(user_id,at,operation,provider)
      SELECT 'viewer',i,'translation','local' FROM n;`);
    db.prepare("INSERT INTO messages(id,sender_id,receiver_id,created_at,text) VALUES (?,?,?,?,?)")
      .run("m","owner","viewer",new Date().toISOString(),"nota de homologação");
    encrypted=db.prepare("SELECT body_sealed FROM messages WHERE id='m'").pluck().get();
    assert.ok(encrypted && !encrypted.includes("nota"));
    stats=exportSql(db,line=>{sql+=line;});
    exportSql(db,line=>{verify+=line;},{verifyOnly:true});
  } finally {closeEvents();db.close();}
  assert.deepEqual(stats.omittedUniqueIndexes,[]);
  run("initdb",["-D",directory,"--encoding=UTF8","--locale=C","--auth-local=peer","--auth-host=reject"]);
  appendFileSync(join(directory,"postgresql.conf"),"\nlisten_addresses = ''\nunix_socket_directories = '"+root+"'\n");
  run("pg_ctl",["-D",directory,"-w","-l",join(root,"postgres.log"),"start"]);
  started=true;
  const lines = /^INSERT INTO datatree_import\."root_usage" .*;$/gm;
  const batches = sql.match(lines);
  assert.equal(batches.length,16);
  // Omitting even one complete statement still produces syntactically valid SQL.
  // The generated in-transaction cardinality guard must abort the entire import.
  assert.throws(()=>query(sql.replace(batches[0],"")),e=>/Contagem divergente/.test(e.stderr));
  assert.equal(query("SELECT count(*) FROM pg_namespace WHERE nspname='datatree_import';"),"0");
  // Swap two values without changing cardinality, aggregate sums or IDs.
  const swapped = batches[0].replace(/,(1|2),/g,(_,n)=>n==="1" ? ",2," : ",1,");
  assert.notEqual(swapped,batches[0]);
  assert.throws(()=>query(sql.replace(batches[0],swapped)),e=>/Conteúdo divergente em .*root_usage/.test(e.stderr));
  assert.equal(query("SELECT count(*) FROM pg_namespace WHERE nspname='datatree_import';"),"0");
  query(sql);
  query(verify);
  assert.throws(()=>query(sql),e=>/already exists/.test(e.stderr));
  query(verify);
  const reversible = (change,reason) => {
    query(change[0]);
    assert.throws(()=>query(verify),e=>reason.test(e.stderr));
    query(change[1]);
    query(verify);
  };
  reversible(["ALTER TABLE datatree_import.users ADD COLUMN extra text;",
    "ALTER TABLE datatree_import.users DROP COLUMN extra;"],/Colunas divergentes/);
  // Keep the same expression shape as the exporter, changing just the bytes.
  const setRole=text=>`ALTER TABLE datatree_import.users ALTER COLUMN role
    SET DEFAULT convert_from(decode('${Buffer.from(text).toString("hex")}','hex'),'UTF8');`;
  reversible([setRole("Alterado"),setRole("Usuário")],/Valores padrão divergentes/);
  const openIndex=filter=>`DROP INDEX datatree_import.appeal_open;
    CREATE UNIQUE INDEX appeal_open ON datatree_import.appeals(user_id ASC NULLS FIRST) WHERE reviewed_at IS ${filter};`;
  reversible([openIndex("NOT NULL"),openIndex("NULL")],/Índices divergentes/);
  reversible(["UPDATE datatree_import.root_usage SET at=0 WHERE rowid=1;",
    "UPDATE datatree_import.root_usage SET at=1 WHERE rowid=1;"],/Conteúdo divergente/);
  const advance=n=>`SELECT setval(pg_get_serial_sequence('datatree_import.root_usage','rowid'),${n},true);`;
  reversible([advance(2049),advance(2048)],/Sequência divergente/);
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
  assert.equal(query(schema+`SELECT count(*),sum(at) FROM root_usage;`),"2048|2098176");
  const imported=query(schema+"SELECT body_sealed FROM messages WHERE id='m' AND text='';");
  assert.ok(encrypted===imported);
  assert.equal(query(schema+"SELECT count(*) FROM moderation_log WHERE reason='' AND length(sealed)>0;"),"1");
  assert.throws(()=>query(schema+"UPDATE moderation_log SET reason='aberto';"),e=>/check constraint/.test(e.stderr));
  assert.throws(()=>query(schema+"UPDATE users SET penalty_reason='aberto';"),e=>/check constraint/.test(e.stderr));
  assert.equal(query(schema+"SELECT sealed FROM profile_identity WHERE user_id='owner' AND resume='{}';"),resume);
  assert.throws(()=>query(schema+"UPDATE profile_identity SET resume='aberto' WHERE user_id='owner';"),e=>/check constraint/.test(e.stderr));
  assert.equal(query(schema+"SELECT sealed FROM profile_cards WHERE user_id='owner' AND title='' AND links='[]';"),card);
  assert.throws(()=>query(schema+"UPDATE profile_cards SET title='aberto' WHERE user_id='owner';"),e=>/check constraint/.test(e.stderr));
  assert.throws(()=>query(schema+"UPDATE messages SET text='aberto' WHERE id='m';"),e=>/check constraint/.test(e.stderr));
  assert.throws(()=>query(schema+`
    INSERT INTO spaces(id,owner_id,kind,name,description,city,public,directory,created_at)
      VALUES ('g','owner','group','Grupo','','',0,0,'2026');
    INSERT INTO space_entries(id,space_id,author_id,kind,body,created_at)
      VALUES ('e','g','owner','message','aberto','2026');`),e=>/check constraint/.test(e.stderr));
  const writers = 8;
  const inserts = await Promise.all(Array.from({length:writers},(_,i)=>parallelQuery(schema+`
    BEGIN;
    INSERT INTO root_usage(user_id,at,operation,provider) VALUES('viewer',${2049+i},'translation','local') RETURNING rowid;
    INSERT INTO appeals(id,user_id,message,created_at) VALUES('open-${i}','owner','',50)
      ON CONFLICT (user_id) WHERE reviewed_at IS NULL DO NOTHING;
    COMMIT;`)));
  assert.equal(new Set(inserts).size,writers);
  assert.ok(inserts.every(id=>Number(id)>2048));
  assert.equal(query(schema+"SELECT count(*) FROM appeals WHERE reviewed_at IS NULL;"),"1");
  console.log(JSON.stringify({postgres:query("SHOW server_version;"),...stats,rollback:true,
    missingBatchRejected:true,swappedValuesRejected:true,reconciliation:true,indexDriftRejected:true,defaultDriftRejected:true,protectedColumns:true,batches:batches.length,writers}));
} finally {
  if (started) run("pg_ctl",["-D",directory,"-w","-m","fast","stop"]);
  rmSync(root,{recursive:true,force:true});
}
