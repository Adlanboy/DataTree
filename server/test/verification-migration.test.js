import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migrate } from "../src/migrations.js";

test("migração 8 mantém o registro anterior sem atribuir emissor nem consentimento retroativo", t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE profile_proofs(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      nonce TEXT, expires INTEGER, verified_until INTEGER);
    INSERT INTO users VALUES ('u');
    INSERT INTO profile_proofs VALUES ('u','previous',100,200);`);
  migrate(db);
  migrate(db);
  assert.deepEqual(db.prepare("SELECT * FROM profile_proofs").get(),{
    user_id:"u",nonce:"previous",expires:100,verified_until:200,
    challenge_scope:null,verified_scope:null,age_consent:0,
  });
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
});
