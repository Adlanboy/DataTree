import {openapi} from "./openapi.js";
import {monitorEventLoopDelay} from 'node:perf_hooks';

export function installOperations(app,db,auth) {
  const delay=monitorEventLoopDelay({resolution:50});
  delay.enable();
  const flags={
    assistant:process.env.DATATREE_ASSISTANT!=="0",
    calls:process.env.DATATREE_CALLS!=="0",
    signup:process.env.DATATREE_REGISTRATION!=="0"
  };
  const off=(_req,res)=>res.status(503).json({error:"Recurso desativado nesta instância."});
  if (!flags.assistant) app.use("/api/assistant",off);
  if (!flags.calls) app.use("/api/calls",off);
  if (!flags.signup) app.post("/api/auth/register",off);
  let contract;
  app.get("/api/openapi.json",auth,(_req,res)=>res.json(contract??=openapi(app)));
  const stats={requests:0,errors:0,pending:0};
  app.use('/api',(req,res,next)=>{
    stats.pending++;
    res.once('close',()=>{
      stats.pending--;stats.requests++;
      if (res.statusCode>=500||!res.writableFinished) stats.errors++;
    });
    next();
  });
  app.get('/api/ready',(_req,res)=>{
    try {
      if (!db.open||!db.prepare('SELECT 1 FROM schema_migrations LIMIT 1').get()) throw Error();
      res.json({ok:true});
    } catch {res.status(503).json({ok:false});}
  });
  app.get('/api/operations',auth,(req,res)=>{
    if (req.account.account_role!=='dev') return res.sendStatus(403);
    res.json({...stats,flags,uptimeSeconds:Math.floor(process.uptime()),rssBytes:process.memoryUsage().rss,
      loopP99ms:Math.round(delay.percentile(99)/1e6),apiErrors:stats.errors});
  });
}
