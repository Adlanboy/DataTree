import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";
import { auditContext,protectModeration,recordDecision } from "../src/security/moderation-fields.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";
import { finishRestoredFields } from "../src/security/upgrade-restored-fields.js";

test("migração 13 retoma a revisão administrativa e preserva a justificativa da conta na rotação", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,penalty_reason TEXT NOT NULL DEFAULT '');
    CREATE TABLE moderation_log(id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,target_id TEXT,
      post_id TEXT,action TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<129)
      INSERT INTO users SELECT 'u'||i,'Punição '||i FROM ids;
    INSERT INTO moderation_log SELECT 'log'||id,'dev',id,NULL,'ban','Nota '||id,'2026-12-20' FROM users;`);
  const old=randomBytes(32).toString("hex"),next=randomBytes(32).toString("hex");
  const legacy=vault(old);
  migrate(db);
  let n=0;
  assert.throws(()=>protectModeration(db,{seal(...args) {
    if(++n===70) throw Error("interrompido");
    return legacy.seal(...args);
  }}),/interrompido/);
  assert.equal(db.prepare("SELECT count(*) n FROM moderation_log WHERE reason=''").get().n,64);
  assert.throws(()=>protectModeration(db,{seal(...args) {
    if(++n===205) throw Error("pausa");
    return legacy.seal(...args);
  }}),/pausa/);
  assert.equal(db.prepare("SELECT count(*) n FROM users WHERE penalty_reason=''").get().n,64);
  rotateFields(db,old,next);
  finishRestoredFields(db,next);
  migrate(db);
  const fields=vault(next),penalties=protectModeration(db,fields);
  const rows=db.prepare("SELECT * FROM moderation_log").all();
  assert.equal(rows.length,129);
  for(const row of rows) {
    assert.equal(row.reason,"");
    assert.equal(fields.open(row.sealed,auditContext(row)),"Nota "+row.target_id);
    assert.equal(penalties.read(row.target_id),"Punição "+row.target_id.slice(1));
  }
  assert.throws(()=>legacy.open(rows[0].sealed,auditContext(rows[0])));
  assert.throws(()=>fields.open(rows[0].sealed,auditContext({...rows[0],actor_id:"outro"})));
  assert.throws(()=>db.exec("UPDATE moderation_log SET reason='aberto'"),/protegido/);
  assert.throws(()=>db.exec("UPDATE users SET penalty_reason='aberto'"),/protegido/);
  assert.equal(db.prepare("SELECT count(*) n FROM users WHERE penalty_reason<>''").get().n,0);
  penalties.set("u1","");
  assert.equal(penalties.read("u1"),"");
  recordDecision(db,fields,{id:"extra",actor:"dev",target:"u1",action:"clear",reason:"Revisão",at:"2026-12-21"});
  const fresh=db.prepare("SELECT * FROM moderation_log WHERE id='extra'").get();
  assert.equal(fields.open(fresh.sealed,auditContext(fresh)),"Revisão");
});
