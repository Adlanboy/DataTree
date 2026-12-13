import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {installTransport} from '../src/security/transport.js';

test('JSON inválido recebe proteções e consome a cota por origem antes da leitura do corpo',async t=>{
  const app=express();
  installTransport(app);
  app.post('/api/auth/login',(_req,res)=>res.sendStatus(204));
  app.use((err,_req,res,_next)=>res.sendStatus(err.status || 500));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const post=async body=>{
    const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/login',{
      method:'POST',body,headers:{'Content-Type':'application/json'}});
    await result.text();
    assert.equal(result.headers.get('cache-control'),'private, no-store');
    assert.ok(result.headers.get('x-request-id'));
    return result;
  };
  assert.equal((await post(JSON.stringify({input:'x'.repeat(2*1024*1024)}))).status,413);
  for(let i=0;i<29;i++) assert.equal((await post('{')).status,400);
  const refused=await post('{}');
  assert.equal(refused.status,429);
  assert.ok(Number(refused.headers.get('retry-after'))>0);
});
