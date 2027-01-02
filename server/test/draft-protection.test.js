import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { protectDrafts } from "../src/post-drafts.js";
import { vault } from "../src/security/vault.js";

test("migração de rascunhos retoma em lotes, preserva revisões e vincula a cifra ao titular",t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  const fields=vault(randomBytes(32));
  db.exec(`CREATE TABLE post_drafts(owner_id TEXT PRIMARY KEY,content TEXT,file_id TEXT,
    image_alt TEXT,options TEXT,revision TEXT,updated_at TEXT)`);
  const insert=db.prepare("INSERT INTO post_drafts VALUES (?,?,?,?,?,?,?)");
  for(let i=0;i<130;i++)
    insert.run(String(i),"privado "+i,"file","descrição","{\"tag\":\"cinema\"}","rev","now");
  let reads=0;
  assert.throws(()=>protectDrafts(db,{seal(...args){
    if(++reads===70) throw new Error("interrupção");
    return fields.seal(...args);
  }}),/interrupção/);
  assert.equal(db.prepare("SELECT count(*) n FROM post_drafts WHERE sealed IS NOT NULL").get().n,64);
  const read=protectDrafts(db,fields);
  assert.equal(db.prepare("SELECT count(*) n FROM post_drafts WHERE content<>'' OR image_alt<>'' OR options<>'{}' OR sealed IS NULL").get().n,0);
  assert.deepEqual(read("129"),{content:"privado 129",fileId:"file",imageAlt:"descrição",options:{tag:"cinema"},revision:"rev",updatedAt:"now"});
  assert.equal(protectDrafts(db,fields)("0").content,"privado 0");
  assert.throws(()=>protectDrafts(db,vault(randomBytes(32)))("1"));
  db.exec("UPDATE post_drafts SET file_id=NULL WHERE owner_id='129'");
  assert.equal(read("129").imageAlt,"");
  db.exec("UPDATE post_drafts SET sealed=(SELECT sealed FROM post_drafts WHERE owner_id='1') WHERE owner_id='2'");
  assert.throws(()=>read("2"));
  db.exec("UPDATE post_drafts SET revision='other' WHERE owner_id='1'");
  assert.throws(()=>read("1"));
});
