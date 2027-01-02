import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";
import { protectSpaceContent } from "../src/security/space-content.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";

test("migração 10 retoma os lotes, protege opções, autentica o espaço e permite rotação", t => {
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE space_entries(id TEXT PRIMARY KEY,space_id TEXT,author_id TEXT,kind TEXT,body TEXT NOT NULL,
      options TEXT,created_at TEXT);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<130)
      INSERT INTO space_entries SELECT 'id'||i,'grupo','a','poll','Escolha '||i,'["chá","café"]','2026' FROM ids;
    INSERT INTO space_entries VALUES ('evt','grupo','a','event','Feira',NULL,'2026');`);
  migrate(db);
  const old=randomBytes(32).toString("hex"), next=randomBytes(32).toString("hex");
  const fields=vault(old);
  let n=0;
  assert.throws(()=>protectSpaceContent(db,{seal(...args) {
    if (++n===68) throw Error("interrupção");
    return fields.seal(...args);
  }}),/interrupção/);
  assert.equal(db.prepare("SELECT count(*) FROM space_entries WHERE options IS NOT NULL").pluck().get(),66);
  migrate(db);
  const reader=protectSpaceContent(db,fields);
  const find=db.prepare("SELECT * FROM space_entries WHERE id=?");
  const row=find.get("id1");
  assert.equal(row.body,"");
  assert.equal(row.options,null);
  const original={body:"Escolha 1",options:'["chá","café"]'};
  assert.deepEqual(reader.open(row),original);
  for (const column of ["space_id","id","author_id","kind","created_at"])
    assert.throws(()=>reader.open({...row,[column]:column==="kind"?"task":"outro"}));
  assert.throws(()=>db.exec("UPDATE space_entries SET body='aberto' WHERE id='id1'"),/protegido/);
  assert.equal(reader.open(find.get("evt")).body,"Feira");
  assert.equal(rotateFields(db,old,next),130);
  assert.throws(()=>reader.open(find.get("id1")));
  assert.deepEqual(protectSpaceContent(db,vault(next)).open(find.get("id1")),original);
});
