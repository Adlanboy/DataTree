import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import {randomBytes} from "node:crypto";
import {mkdtempSync, mkdirSync, existsSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {migrate} from "../src/migrations.js";
import {protectDevices} from "../src/security/devices.js";
import {protectDrafts} from "../src/post-drafts.js";
import {protectSpaceContent} from "../src/security/space-content.js";
import {protectSchedule} from "../src/security/scheduled-messages.js";
import {vault} from "../src/security/vault.js";
import {bindFieldKey,rotateFields,verifyFieldKey} from "../src/security/rotate-fields.js";
import {verifyBackup} from "../src/pilot-backup-integrity.js";

const secret=()=>randomBytes(32).toString("hex");
function prepare(db,key) {
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES('u');
    CREATE TABLE files(id TEXT PRIMARY KEY,stored_name TEXT);
    CREATE TABLE spaces(id TEXT PRIMARY KEY);
    CREATE TABLE posts(id TEXT PRIMARY KEY);
    CREATE TABLE post_drafts(owner_id TEXT PRIMARY KEY,content TEXT,file_id TEXT,
      image_alt TEXT,options TEXT,revision TEXT,updated_at TEXT);
    INSERT INTO post_drafts VALUES ('u','meu rascunho',NULL,'','{}','rev','now');`);
  migrate(db);
  const fields=vault(key);
  db.prepare("INSERT INTO account_security(user_id,totp,pending) VALUES ('u',?,?)")
    .run(fields.seal("otp","otp:u"),fields.seal("pending","otp:u"));
  db.prepare("INSERT INTO root_usage VALUES ('u',1,'ask','local',?)").run(fields.seal("resposta","ai:u"));
  db.exec("INSERT INTO sessions VALUES('s','u','tablet',1,2,NULL,1,0)");
  const log=db.prepare("INSERT INTO security_events(user_id,action,device,at) VALUES('u','login','tablet',?)");
  for(let i=0;i<131;i++) log.run(i+1);
  protectDevices(db,fields);
  protectDrafts(db,fields);
}
function check(db,key) {
  const fields=vault(key);
  verifyFieldKey(db,fields);
  assert.equal(fields.open(db.prepare("SELECT totp FROM account_security").get().totp,"otp:u"),"otp");
  assert.equal(fields.open(db.prepare("SELECT result FROM root_usage").get().result,"ai:u"),"resposta");
  assert.equal(protectDrafts(db,fields)("u").content,"meu rascunho");
  const devices=protectDevices(db,fields);
  assert.equal(devices.openSession("u",db.prepare("SELECT * FROM sessions").get()),"tablet");
  for(const row of db.prepare("SELECT * FROM security_events").all()) assert.equal(devices.openEvent("u",row),"tablet");
}

test("rotação é atômica, autentica a nova chave e permite uma segunda rotação",t=>{
  const db=new Database(":memory:"), old=secret(), next=secret();
  t.after(()=>db.close());
  prepare(db,old);
  assert.throws(()=>rotateFields(db,old,old),/distinta/);
  assert.throws(()=>rotateFields(db,old,"curta"),/distinta/);
  const before=db.prepare("SELECT sealed FROM post_drafts").get().sealed;
  db.exec("UPDATE post_drafts SET sealed='incorreto'");
  assert.throws(()=>rotateFields(db,old,next),/incompatível/);
  db.prepare("UPDATE post_drafts SET sealed=?").run(before);
  check(db,old);
  assert.equal(rotateFields(db,old,next),136);
  assert.throws(()=>verifyFieldKey(db,vault(old)),/incompatível/);
  check(db,next);
  assert.equal(rotateFields(db,next,old),136);
  check(db,old);
});

test("restauração troca a chave somente na pasta nova e não imprime segredos",async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"dt-key-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const [data,uploads,backup,other,bad]=["data","files","backup","dest","bad"].map(dir=>path.join(root,dir));
  mkdirSync(data);mkdirSync(uploads);
  const old=secret(), next=secret();
  const db=new Database(path.join(data,"datatree.sqlite"));
  prepare(db,old);
  db.exec("INSERT INTO spaces VALUES ('g')");
  const entry={id:"e",space_id:"g",author_id:"u",kind:"task",created_at:"2026"};
  const payload=protectSpaceContent(db,vault(old)).pack(entry,"Revisar anexo",null);
  db.prepare(`INSERT INTO space_entries(id,space_id,author_id,kind,created_at,body,content_sealed)
    VALUES (@id,@space_id,@author_id,@kind,@created_at,'',@sealed)`).run({...entry,sealed:payload.sealed});
  const draft={id:"job",sender_id:"u",receiver_id:"u",send_at:"2025-01-01",client_key:"ref"};
  const sealed=protectSchedule(db,vault(old)).seal(draft,"aguardar revisão");
  db.prepare(`INSERT INTO chat_schedule(id,sender_id,receiver_id,send_at,client_key,text,sealed)
    VALUES (@id,@sender_id,@receiver_id,@send_at,@client_key,'',@sealed)`).run({...draft,sealed});
  db.close();
  function run(script,key,...args) {
    const file=fileURLToPath(new URL("../src/"+script+"-pilot.js",import.meta.url));
    const result=spawnSync(process.execPath,[file,...args],{encoding:"utf8",env:{...process.env,
      PILOT_DATA_DIR:data,PILOT_UPLOAD_DIR:uploads,FIELD_SECRET:key,NEXT_FIELD_SECRET:next}});
    for(const value of [old,key,next]) assert.ok(!(result.stdout+result.stderr).includes(value));
    return result.status;
  }
  assert.equal(run("backup",old,backup),0);
  assert.equal(run("restore",secret(),backup,bad,"--rotate-fields"),1);
  assert.equal(existsSync(path.join(bad,"backup.json")),false);
  assert.equal(run("restore",old,backup,other,"--rotate-fields"),0);
  await verifyBackup(backup);
  await verifyBackup(other);
  const copy=new Database(path.join(other,"data","datatree.sqlite"));
  try {
    check(copy,next);
    const task=copy.prepare("SELECT * FROM space_entries").get();
    assert.equal(protectSpaceContent(copy,vault(next)).open(task).body,"Revisar anexo");
    assert.throws(()=>protectSpaceContent(copy,vault(old)).open(task));
    const job=copy.prepare("SELECT * FROM chat_schedule").get();
    assert.equal(job.failed,1);
    assert.equal(protectSchedule(copy,vault(next)).read(job),"aguardar revisão");
    assert.equal(copy.prepare("SELECT pending FROM account_security").get().pending,null);
    assert.ok(copy.prepare("SELECT revoked_at FROM sessions").get().revoked_at);
  } finally {copy.close();}
});

test("migra recursos e denúncias antigos, separa contextos e roda a chave dos dois",async t=>{
  const {protectCases}=await import("../src/security/case-fields.js");
  const db=new Database(":memory:"), old=secret(), next=secret();
  t.after(()=>db.close());
  prepare(db,old);
  db.exec(`INSERT INTO appeals(id,user_id,message,decision,created_at,reviewed_at) VALUES('a','u','recurso','resultado',1,2);
    CREATE TABLE chat_reports(id TEXT,message_id TEXT,details TEXT,excerpt TEXT,reviewed_at TEXT);
    INSERT INTO chat_reports VALUES ('b','m','motivo','trecho',NULL);`);
  for (const key of [old,next]) {
    const a=protectCases(db,vault(key),"appeals");
    const b=protectCases(db,vault(key),"chat_reports");
    const appeal=db.prepare("SELECT * FROM appeals").get(), report=db.prepare("SELECT * FROM chat_reports").get();
    assert.equal(appeal.message,"");
    assert.equal(appeal.decision,null);
    assert.equal(report.details,"");
    assert.equal(report.excerpt,null);
    assert.deepEqual(a.open(appeal),{message:"recurso",decision:"resultado"});
    assert.deepEqual(b.open(report),{details:"motivo",excerpt:"trecho"});
    assert.throws(()=>a.open({...appeal,user_id:"z"}));
    assert.throws(()=>b.open({...report,message_id:"outra"}));
    assert.throws(()=>a.open({...appeal,sealed:report.sealed}));
    if (key===old) assert.equal(rotateFields(db,old,next),138);
  }
});

test("protege denúncias de posts e comentários abertas e encerradas em lotes e rotaciona sem trocar autores",async t=>{
  const {protectCases}=await import("../src/security/case-fields.js");
  const db=new Database(":memory:"),old=secret(),next=secret();
  t.after(()=>db.close());
  prepare(db,old);
  const kinds=["post","comment"];
  const check=(kind,key)=>{
    const table=kind+"_reports";
    const fields=protectCases(db,vault(key),table);
    const rows=db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all();
    assert.equal(rows.length,65);
    for(const [i,row] of rows.entries()){
      assert.equal(row.details,"");
      assert.equal(row.content_snapshot,null);
      assert.deepEqual(fields.open(row),{details:"relato-"+i,excerpt:i?"trecho-"+i:null});
      assert.equal(row.closed_at,i%2?"fim":null);
    }
    assert.throws(()=>fields.open({...rows[0],reporter_id:"outro"}));
    assert.throws(()=>fields.open({...rows[0],category:"outra"}));
    assert.throws(()=>fields.open({...rows[0],sealed:rows[1].sealed}));
    return rows[0].sealed;
  };
  for(const kind of kinds){
    db.exec(`CREATE TABLE ${kind}_reports(${kind}_id TEXT,reporter_id TEXT,category TEXT,details TEXT NOT NULL,
      content_snapshot TEXT,created_at TEXT,closed_at TEXT)`);
    const insert=db.prepare(`INSERT INTO ${kind}_reports VALUES('alvo',?,'spam',?,?,'inicio',?)`);
    for(let i=0;i<65;i++) insert.run("usuario-"+i,"relato-"+i,i?"trecho-"+i:null,i%2?"fim":null);
    assert.equal(check(kind,old),check(kind,old));
  }
  const post=db.prepare("SELECT * FROM post_reports LIMIT 1").get();
  const comment=db.prepare("SELECT * FROM comment_reports LIMIT 1").get();
  assert.throws(()=>protectCases(db,vault(old),"post_reports").open({...post,sealed:comment.sealed}));
  assert.equal(rotateFields(db,old,next),266);
  for(const kind of kinds) check(kind,next);
  assert.throws(()=>check("post",old));
});

test("agenda legada preserva lotes e falhas, associa o destino e aceita rotação somente íntegra",t=>{
  const db=new Database(":memory:"),old=secret(),next=secret();
  t.after(()=>db.close());
  db.exec(`CREATE TABLE chat_schedule (id TEXT PRIMARY KEY,sender_id TEXT,receiver_id TEXT,
    text TEXT NOT NULL,send_at TEXT NOT NULL,client_key TEXT NOT NULL,failed INTEGER DEFAULT 0,
    UNIQUE(sender_id,client_key))`);
  const add=db.prepare("INSERT INTO chat_schedule VALUES(?,'u','u',?,'2030-05-01',?,?)");
  for(let i=0;i<130;i++) add.run("id"+i,"mensagem "+i,"key"+i,i%2);
  prepare(db,old);
  migrate(db);
  const legacy=protectSchedule(db,vault(old));
  const read=db.prepare("SELECT * FROM chat_schedule WHERE id='id129'");
  const row=read.get();
  assert.equal(row.failed,1);
  assert.equal(db.prepare("SELECT count(*) n FROM chat_schedule WHERE text<>'' OR sealed IS NULL").get().n,0);
  assert.equal(legacy.read(row),"mensagem 129");
  for(const key of ["sender_id","receiver_id","id","client_key","send_at"])
    assert.equal(legacy.read({...row,[key]:"outro"}),null);
  protectSchedule(db,vault(old));
  assert.equal(read.get().sealed,row.sealed);
  const update=db.prepare("UPDATE chat_schedule SET receiver_id=? WHERE id='id129'");
  update.run("outro");
  assert.throws(()=>rotateFields(db,old,next),/incompatível/);
  assert.equal(legacy.read(db.prepare("SELECT * FROM chat_schedule WHERE id='id0'").get()),"mensagem 0");
  update.run("u");
  assert.equal(rotateFields(db,old,next),266);
  assert.equal(legacy.read(read.get()),null);
  assert.equal(protectSchedule(db,vault(next)).read(read.get()),"mensagem 129");
});

test("o primeiro vínculo rejeita uma chave incompatível sem marcar a base anterior", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  const key=secret(), other=secret();
  prepare(db,key);
  assert.throws(()=>bindFieldKey(db,vault(other)),/incompatível/);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='field_key_check'").get(),undefined);
  bindFieldKey(db,vault(key));
  bindFieldKey(db,vault(key));
  check(db,key);
  assert.throws(()=>bindFieldKey(db,vault(other)),/incompatível/);
  rotateFields(db,key,other);
  bindFieldKey(db,vault(other));
  check(db,other);
});

test("o destino rotacionado termina a proteção legada antes de emitir o manifesto", async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"dt-legacy-key-"));
  let copy, db;
  t.after(()=>{
    if (copy?.open) copy.close();
    if (db?.open) db.close();
    rmSync(root,{recursive:true,force:true});
  });
  const [data,uploads,backup,other]=["data","files","backup","dest"].map(dir=>path.join(root,dir));
  mkdirSync(data); mkdirSync(uploads);
  const old=secret(), next=secret();
  db=new Database(path.join(data,"datatree.sqlite"));
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('u');
    CREATE TABLE files(id TEXT PRIMARY KEY,stored_name TEXT);
    CREATE TABLE posts(id TEXT PRIMARY KEY);
    CREATE TABLE spaces(id TEXT PRIMARY KEY); INSERT INTO spaces VALUES ('g');
    CREATE TABLE messages(id TEXT PRIMARY KEY,sender_id TEXT,receiver_id TEXT,created_at TEXT,text TEXT);
    INSERT INTO messages VALUES ('m','u','u','2026','minha nota');
    CREATE TABLE space_entries(id TEXT PRIMARY KEY,space_id TEXT,author_id TEXT,kind TEXT,created_at TEXT,body TEXT,options TEXT);
    INSERT INTO space_entries VALUES ('e','g','u','poll','2026','Votação','["chá","café"]');
    CREATE TABLE post_drafts(owner_id TEXT PRIMARY KEY,content TEXT,file_id TEXT,revision TEXT,updated_at TEXT);
    INSERT INTO post_drafts(rowid,owner_id,content,file_id,revision,updated_at) VALUES (-9223372036854775808,'u','original',NULL,'r','2026');
    CREATE TABLE feed_filters(user_id TEXT,term TEXT); INSERT INTO feed_filters VALUES ('u','privado');`);
  db.close();
  for (const [script,...args] of [["backup",backup],["restore",backup,other,"--rotate-fields"]]) {
    const file=fileURLToPath(new URL("../src/"+script+"-pilot.js",import.meta.url));
    const result=spawnSync(process.execPath,[file,...args],{encoding:"utf8",env:{...process.env,
      PILOT_DATA_DIR:data,PILOT_UPLOAD_DIR:uploads,FIELD_SECRET:old,NEXT_FIELD_SECRET:next}});
    assert.equal(result.status,0);
  }
  await verifyBackup(backup);
  await verifyBackup(other);
  copy=new Database(path.join(other,"data","datatree.sqlite"),{readonly:true});
  const {messageContext}=await import("../src/security/message-body.js");
  const {spaceContext}=await import("../src/security/space-content.js");
  const {filterContext}=await import("../src/security/feed-fields.js");
  const fields=vault(next);
  const poll=copy.prepare("SELECT * FROM space_entries").get();
  assert.equal(poll.body,"");
  assert.equal(poll.options,null);
  assert.deepEqual(JSON.parse(fields.open(poll.content_sealed,spaceContext(poll))),{body:"Votação",options:'["chá","café"]'});
  const msg=copy.prepare("SELECT * FROM messages").get();
  assert.equal(msg.text,"");
  assert.equal(fields.open(msg.body_sealed,messageContext(msg)),"minha nota");
  const filter=copy.prepare("SELECT * FROM feed_filters").get();
  assert.deepEqual(JSON.parse(fields.open(filter.sealed,filterContext(filter))),["privado"]);
  assert.equal(copy.prepare("SELECT count(*) FROM sqlite_master WHERE name='legacy_feed_filters'").pluck().get(),0);
  const draft=copy.prepare("SELECT * FROM post_drafts").get();
  assert.equal(draft.content,"");
  assert.ok(draft.sealed);
});
