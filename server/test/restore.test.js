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
