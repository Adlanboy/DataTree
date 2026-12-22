import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";
import { protectCards } from "../src/security/card-fields.js";
import { rotateFields } from "../src/security/rotate-fields.js";
import { vault } from "../src/security/vault.js";
import { finishRestoredFields } from "../src/security/upgrade-restored-fields.js";

test("migração 11 retoma cartões, isola titulares e permite rotação durante a recuperação", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE profile_cards(user_id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
      theme TEXT NOT NULL, links TEXT NOT NULL, published INTEGER NOT NULL);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<130)
    INSERT INTO users SELECT 'id'||i FROM ids;
    INSERT INTO profile_cards SELECT id,'Nome '||id,'Texto privado','claro',
      '[{"label":"Site","url":"https://example.test/"}]',rowid%2 FROM users;`);
  migrate(db);
  const old=randomBytes(32).toString("hex"), next=randomBytes(32).toString("hex");
  const fields=vault(old);
  let n=0;
  assert.throws(()=>protectCards(db,{seal(...args){
    if (++n===68) throw Error("interrupção");
    return fields.seal(...args);
  }}),/interrupção/);
  assert.equal(db.prepare("SELECT count(*) FROM profile_cards WHERE sealed IS NULL").pluck().get(),66);
  migrate(db);
  const before=db.prepare("SELECT * FROM profile_cards WHERE sealed IS NOT NULL LIMIT 1").get();
  assert.equal(rotateFields(db,old,next),64);
  finishRestoredFields(db,next);
  const reader=protectCards(db,vault(next));
  const rows=db.prepare("SELECT rowid,* FROM profile_cards").all();
  assert.equal(rows.length,130);
  for (const row of rows) {
    assert.equal(row.published,row.rowid%2);
    assert.equal(row.title+row.description+row.theme+row.links,"[]");
    assert.deepEqual(reader.open(row),{title:"Nome "+row.user_id,description:"Texto privado",theme:"claro",
      links:[{label:"Site",url:"https://example.test/"}]});
  }
  assert.throws(()=>reader.open(before));
  assert.throws(()=>reader.open({...rows[0],user_id:rows[1].user_id}));
  assert.throws(()=>db.exec("UPDATE profile_cards SET title='aberto'"),/protegido/);
  assert.throws(()=>db.exec("INSERT INTO profile_cards VALUES('outro','texto','','claro','[]',0,NULL)"),/protegido/);
});
