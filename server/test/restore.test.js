import { createReplicas } from "../src/file-replicas.js";
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
test('restauração confere cópia, recusa destino usado e backup adulterado',()=>{
  const root=mkdtempSync(path.join(tmpdir(),'restore-'));
  const [data,uploads,backup,dest]=['data','uploads','backup','restored'].map(x=>path.join(root,x));
  const run=(script,...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../src/'+script+'-pilot.js',import.meta.url)),...args],
    {encoding:'utf8',env:{...process.env,PILOT_DATA_DIR:data,PILOT_UPLOAD_DIR:uploads}});
  try {
    mkdirSync(data);mkdirSync(uploads);
    const db=new Database(path.join(data,'datatree.sqlite'));
    db.exec("CREATE TABLE files(id TEXT PRIMARY KEY,stored_name TEXT);INSERT INTO files VALUES('original','single');CREATE TABLE sessions(revoked_at INTEGER); INSERT INTO sessions VALUES(NULL)");
    db.close();writeFileSync(path.join(uploads,'single'),'temporary');
    const copied=run('backup',backup);assert.equal(copied.status,0,copied.stderr);
    const result=run('restore',backup,dest);assert.equal(result.status,0,result.stderr);
    const restored=new Database(path.join(dest,'data','datatree.sqlite'),{readonly:true});
    assert.ok(restored.prepare('SELECT revoked_at FROM sessions').get().revoked_at);
    restored.close();
    assert.equal(run('restore',backup,dest).status,1);
    const legacy=new Database(path.join(data,'datatree.sqlite'));
    legacy.exec("DROP TABLE sessions;CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('legacy')");
    legacy.close();
    assert.equal(run('backup',backup+'-old').status,0);
    const migrated=run('restore',backup+'-old',dest+'-old');
    assert.equal(migrated.status,0,migrated.stderr);
    const checked=new Database(path.join(dest+'-old','data','datatree.sqlite'),{readonly:true});
    assert.equal(checked.prepare("SELECT reject_legacy FROM account_security WHERE user_id='legacy'").get().reject_legacy,1);
    checked.close();
    const snapshots=new Database(path.join(data,'datatree.sqlite'));
    snapshots.exec("CREATE TABLE file_snapshots(stored_name TEXT);INSERT INTO file_snapshots VALUES('missing-snapshot')");
    snapshots.close();
    assert.equal(run('backup',backup+'-incomplete').status,0);
    const incomplete=run('restore',backup+'-incomplete',dest+'-incomplete');
    assert.equal(incomplete.status,1);
    assert.match(incomplete.stderr,/missing-snapshot/);
    writeFileSync(path.join(backup,'uploads','single'),'changed');
    assert.equal(run('restore',backup,dest+'2').status,1);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test("uma cópia restaurada nunca adota objetos S3 nem repete remoções da origem",async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"restore-replica-"));
  // Windows keeps SQLite files locked until every handle is closed. Use a
  // single teardown so this ordering never depends on the runner's hooks.
  const resources=[];
  function track(resource) {
    resources.unshift(resource);
    return resource;
  }
  t.after(()=>{
    for(const resource of resources) if(resource.open!==false) resource.close();
    rmSync(root,{recursive:true,force:true});
  });
  const [data,uploads,backup,dest]=["data","uploads","backup","restored"].map(x=>path.join(root,x));
  mkdirSync(data);mkdirSync(uploads);
  const db=track(new Database(path.join(data,"datatree.sqlite")));
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE files(id TEXT PRIMARY KEY,owner_id TEXT,stored_name TEXT,size_bytes INTEGER);
    INSERT INTO users VALUES('owner');
    INSERT INTO files VALUES('a','owner','a',1),('b','owner','b',1);`);
  for(const x of ["a","b"]) writeFileSync(path.join(uploads,x),x);
  const config={scope:"a".repeat(64),provider:"Local"};
  const original=track(createReplicas(db,uploads,config));
  original.setEnabled.immediate("owner",true);
  db.exec(`UPDATE replica_jobs SET operation='ready' WHERE file_id='a';
    INSERT INTO replica_blocks SELECT object_id,zeroblob(32) FROM replica_jobs WHERE file_id='a';
    INSERT INTO replica_jobs(object_id,owner_id,file_id,scope,operation)
    SELECT 'deleted',owner_id,'old',scope,'remove' FROM replica_preferences;`);
  const jobs="SELECT object_id,operation FROM replica_jobs ORDER BY object_id";
  const before=db.prepare(jobs).all();
  original.close(); db.close();
  for(const [step,...args] of [["backup",backup],["restore",backup,dest]]) {
    const result=spawnSync(process.execPath,[fileURLToPath(new URL("../src/"+step+"-pilot.js",import.meta.url)),...args],
      {encoding:"utf8",env:{...process.env,PILOT_DATA_DIR:data,PILOT_UPLOAD_DIR:uploads}});
    assert.equal(result.status,0,result.stderr);
  }
  const copy=track(new Database(path.join(dest,"data","datatree.sqlite")));
  const restored=track(createReplicas(copy,path.join(dest,"uploads"),config));
  assert.equal(restored.status("owner").restored,true);
  assert.equal(restored.status("owner").accepted,false);
  restored.added({owner_id:"owner",id:"a"});
  await restored.drain();
  assert.equal(await restored.restore("owner","a"),false);
  assert.deepEqual(copy.prepare(jobs).all(),[]);
  assert.deepEqual(copy.prepare("SELECT * FROM replica_blocks").all(),[]);
  restored.setEnabled.immediate("owner",true);
  assert.equal(restored.status("owner").enabled,true);
  const fresh=copy.prepare(jobs).all();
  assert.equal(fresh.length,2);
  assert.ok(fresh.every(j=>j.operation==="put"&&!before.some(old=>j.object_id===old.object_id)));
  restored.setEnabled.immediate("owner",false);
  assert.ok(copy.prepare(jobs).all().every(j=>j.operation==="remove"));
  for(const dir of [data,path.join(backup,"data")]) {
    const source=track(new Database(path.join(dir,"datatree.sqlite"),{readonly:true}));
    assert.deepEqual(source.prepare(jobs).all(),before);
    source.close();
  }
});
