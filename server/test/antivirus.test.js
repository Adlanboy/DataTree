import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {verifyUpload} from '../src/upload-safety.js';

test('antivírus obrigatório recusa o envio quando indisponível',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'dt-scan-'));
  const file={path:path.join(dir,'sample.txt'),originalname:'sample.txt',mimetype:'text/plain'};
  const env={...process.env};
  t.after(async()=>{
    process.env=env;
    await rm(dir,{recursive:true,force:true});
  });
  const sample=Buffer.from('DataTree harmless rejection fixture');
  await writeFile(file.path,sample);
  process.env.DATATREE_CLAMSCAN='1';
  process.env.PATH=dir;
  await assert.rejects(verifyUpload(file),/indisponível/);
  if(env.DATATREE_TEST_CLAMAV==='1') await t.test('ClamAV reconhece apenas a assinatura de controle e falha com base ausente',async()=>{
    process.env.PATH=env.PATH;
    // A temporary signature of this harmless fixture, no live malware or user files.
    const db=path.join(dir,'fixture.hsb');
    process.env.DATATREE_CLAM_DATABASE=db;
    await assert.rejects(verifyUpload(file),/indisponível/);
    await writeFile(db,createHash('sha256').update(sample).digest('hex')+':'+sample.length+':DataTree.Sample\n');
    await assert.rejects(verifyUpload(file),/bloqueou/);
    await writeFile(file.path,'DataTree accepted sample');
    assert.equal((await verifyUpload(file)).mimetype,'text/plain');
  });
});
