// Always use an isolated loopback instance with disposable data.
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
const root=mkdtempSync(path.join(tmpdir(),'dt-load-'));
Object.assign(process.env,{DATA_DIR:path.join(root,'data'),UPLOAD_DIR:path.join(root,'uploads'),DATATREE_USE_LOCAL_ENV:'false',
  NODE_ENV:'test',SEED_DEMO:'false',DATATREE_INVITE_ONLY:'0',DATATREE_S3_ENABLED:'0',DATATREE_FCM_CREDENTIALS:'',JWT_SECRET:randomUUID()});
const {app,db,closeEvents}=await import('./server.js');
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const base='http://127.0.0.1:'+server.address().port+'/api';
  const {token,user}=await (await fetch(base+'/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'load',name:'Test',email:'load@example.org',password:randomUUID()})})).json();
  const add=db.prepare('INSERT INTO posts(id,author_id,content,created_at) VALUES (?,?,?,?)');
  db.transaction(()=>{for(let i=0;i<100;i++)add.run(randomUUID(),user.id,'Post '+i,new Date().toISOString());})();
  const times=[],errors=[];
  const start=performance.now();
  await Promise.all(Array.from({length:8},async()=>{
    for(let n=0;n<25;n++) {
      const before=performance.now();
      const route=['/feed','/me','/notifications','/conversations','/files'][n%5];
      const response=await fetch(base+route,{headers:{Authorization:'Bearer '+token}});
      await response.arrayBuffer();
      if(!response.ok) errors.push(response.status);
      times.push(performance.now()-before);
    }
  }));
  const ms=performance.now()-start;
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({requests:times.length,concurrency:8,failures:errors.length,rps:Math.round(times.length*1000/ms),
    medianMs:Math.round(times[99]),p95ms:Math.round(times[189]),durationMs:Math.round(ms)}));
  if (errors.length) process.exitCode=1;
} finally {
  closeEvents();await new Promise(resolve=>server.close(resolve));db.close();rmSync(root,{force:true,recursive:true});
}
