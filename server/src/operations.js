import {monitorEventLoopDelay} from 'node:perf_hooks';

export function installOperations(app,db,auth) {
  const delay=monitorEventLoopDelay({resolution:50});
  delay.enable();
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
    res.json({...stats,uptimeSeconds:Math.floor(process.uptime()),rssBytes:process.memoryUsage().rss,
      loopP99ms:Math.round(delay.percentile(99)/1e6),apiErrors:stats.errors});
  });
}
