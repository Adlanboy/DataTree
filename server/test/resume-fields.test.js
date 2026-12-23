import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";
import { protectResumes } from "../src/security/resume-fields.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";
import { finishRestoredFields } from "../src/security/upgrade-restored-fields.js";

test("migração 12 protege os currículos por conta e preserva a política durante retomada e rotação", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  const policy=JSON.stringify({age:"minor",marker:false,audience:"friends"});
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE profile_identity(user_id TEXT PRIMARY KEY, resume TEXT NOT NULL, policy TEXT NOT NULL);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<129)
      INSERT INTO users SELECT 'u'||i FROM ids;`);
  db.prepare(`INSERT INTO profile_identity
    SELECT id,json_object('portfolio','Portfólio '||id,'skills','Ação','experience','🌳'),? FROM users`).run(policy);
  const old=randomBytes(32).toString("hex"),next=randomBytes(32).toString("hex");
  const legacy=vault(old);
  migrate(db);
  let sealed=0;
  assert.throws(()=>protectResumes(db,{seal(...args){
    if (++sealed===71) throw Error("interrompido");
    return legacy.seal(...args);
  }}),/interrompido/);
  assert.equal(db.prepare("SELECT count(*) FROM profile_identity WHERE sealed IS NULL").pluck().get(),65);
  migrate(db);
  const first=db.prepare("SELECT user_id,sealed FROM profile_identity WHERE sealed IS NOT NULL LIMIT 1").get();
  assert.equal(rotateFields(db,old,next),64);
  finishRestoredFields(db,next);
  const reader=protectResumes(db,vault(next));
  const rows=db.prepare("SELECT * FROM profile_identity").all();
  assert.equal(rows.length,129);
  assert.throws(()=>reader.open(first.user_id,first.sealed));
  assert.throws(()=>reader.open(rows[0].user_id,rows[1].sealed));
  for(const row of rows) {
    assert.equal(row.resume,"{}");
    assert.equal(row.policy,policy);
    assert.deepEqual(reader.open(row.user_id,row.sealed),{
      portfolio:"Portfólio "+row.user_id,skills:"Ação",experience:"🌳"
    });
  }
  assert.throws(()=>db.exec("UPDATE profile_identity SET resume='aberto'"),/protegido/);
  assert.throws(()=>db.exec("INSERT INTO profile_identity VALUES('extra','aberto','{}',NULL)"),/protegido/);
  assert.throws(()=>db.exec("UPDATE profile_identity SET sealed=NULL"),/protegido/);
});
