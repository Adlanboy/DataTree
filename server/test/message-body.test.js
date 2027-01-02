import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";
import { protectMessages } from "../src/security/message-body.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";

test("migração 9 retoma histórico, autentica a conversa e reverte rotação incompleta", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES ('a'),('b');
    CREATE TABLE messages(id TEXT PRIMARY KEY,sender_id TEXT,receiver_id TEXT,created_at TEXT,text TEXT NOT NULL);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<130)
      INSERT INTO messages SELECT 'm'||i,'a','b','2026-01-01','Conteúdo 🌿 '||i FROM ids;
    INSERT INTO messages VALUES ('file','a','b','2026-01-02','');`);
  migrate(db);
  const previous=randomBytes(32).toString("hex"),next=randomBytes(32).toString("hex");
  const fields=vault(previous);
  let writes=0;
  assert.throws(()=>protectMessages(db,{...fields,seal(...args){
    if (++writes===65) throw new Error("interrompido");
    return fields.seal(...args);
  }}),/interrompido/);
  assert.equal(db.prepare("SELECT count(*) FROM messages WHERE text<>''").pluck().get(),66);
  migrate(db);
  const reader=protectMessages(db,fields);
  const row=id=>db.prepare("SELECT * FROM messages WHERE id=?").get(id);
  const original=row("m1");
  assert.equal(reader.open(original),"Conteúdo 🌿 1");
  assert.equal(reader.open(row("file")),"");
  assert.equal(db.prepare("SELECT count(*) FROM messages WHERE text<>''").pluck().get(),0);
  for (const key of ["id","sender_id","receiver_id","created_at"])
    assert.throws(()=>reader.open({...original,[key]:"alterado"}));
  assert.throws(()=>db.exec("UPDATE messages SET text='plain' WHERE id='m1'"),/protegido/);
  const last=row("m130");
  const change=db.prepare("UPDATE messages SET body_sealed=? WHERE id='m130'");
  change.run(original.body_sealed);
  assert.throws(()=>rotateFields(db,previous,next),/incompatível/);
  assert.deepEqual(row("m1"),original);
  change.run(last.body_sealed);
  assert.equal(rotateFields(db,previous,next),130);
  const updated=protectMessages(db,vault(next));
  assert.equal(updated.open(row("m130")),"Conteúdo 🌿 130");
  assert.throws(()=>reader.open(row("m1")));
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
});
