import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import Database from "better-sqlite3";
import {installDocumentIndex} from "../src/security/document-index.js";
import {vault} from "../src/security/vault.js";
import {migrate} from "../src/migrations.js";
import {rotateFields} from "../src/security/rotate-fields.js";

test("índice cifra texto legado em lotes e invalida consultas e leituras após remoção e troca da chave",async t=>{
  const db=new Database(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b');
    CREATE TABLE files(id TEXT PRIMARY KEY,owner_id TEXT,original_name TEXT,stored_name TEXT);
    CREATE TABLE file_details(file_id TEXT PRIMARY KEY,indexed_text TEXT NOT NULL);`);
  migrate(db);
  for(let i=0;i<40;i++){
    db.prepare("INSERT INTO files VALUES(?,?,?,?)").run("f"+i,i===39?"b":"a","nota"+i,"name"+i);
    db.prepare("INSERT INTO file_details VALUES(?,?)").run("f"+i,"Confidencial "+i+" çã");
  }
  const old=randomBytes(32).toString("hex"), next=randomBytes(32).toString("hex");
  const fields=vault(old);
  let n=0;
  assert.throws(()=>installDocumentIndex(db,{seal(...args){
    if(++n===18) throw new Error("interrompido");
    return fields.seal(...args);
  }}),/interrompido/);
  assert.equal(db.prepare("SELECT count(*) n FROM file_details WHERE indexed_text=''").get().n,16);
  const documents=installDocumentIndex(db,fields);
  assert.equal(db.prepare("SELECT count(*) n FROM file_details WHERE indexed_text<>''").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM document_index WHERE sealed LIKE '%Confidencial%'").get().n,0);
  assert.equal(documents.read("a","f39"),null);
  const snapshot=documents.read("a","f0");
  const pending=documents.search("a","çã",()=>true);
  documents.remove("a","f0");
  assert.equal(snapshot.valid(),false);
  const result=await pending;
  assert.equal(result.length,38);
  assert.equal(result.some(row=>row.id==="f0"||row.id==="f39"),false);
  let calls=0;
  assert.deepEqual(await documents.search("a","çã",()=>++calls===1),[]);
  assert.equal(rotateFields(db,old,next),39);
  const restored=installDocumentIndex(db,vault(next));
  assert.equal(restored.read("a","f1").text,"Confidencial 1 çã");
  assert.throws(()=>documents.read("a","f1"));
  db.exec("UPDATE document_index SET sealed=(SELECT sealed FROM document_index WHERE file_id='f39') WHERE file_id='f1'");
  assert.throws(()=>restored.read("a","f1"));
  db.exec("UPDATE files SET stored_name='outro' WHERE id='f1'; DELETE FROM files WHERE id='f2'");
  assert.equal(restored.read("a","f1"),null);
  assert.equal(restored.read("a","f2"),null);
});
