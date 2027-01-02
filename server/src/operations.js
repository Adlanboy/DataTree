import {openapi} from "./openapi.js";
import {monitorEventLoopDelay} from "node:perf_hooks";

export function installOperations(app,db,auth) {
  const delay=monitorEventLoopDelay({resolution:50});
  delay.enable();
  const flags={
    assistant:process.env.DATATREE_ASSISTANT!=="0",
    calls:process.env.DATATREE_CALLS!=="0",
    signup:process.env.DATATREE_REGISTRATION!=="0"
  };
  const stats={requests:0,errors:0,pending:0,interrupted:0,limited:0};
  const recent=[];
  app.use("/api",(req,res,next)=>{
    stats.pending++;
    const started=performance.now();
    res.once("close",()=>{
      stats.pending--;
      stats.requests++;
      if (res.statusCode===429) stats.limited++;
      if (res.statusCode<500 && res.writableFinished) return;
      if (!res.writableFinished) stats.interrupted++;
      else stats.errors++;
      // Never collect a raw URL, identifier from the path, body, token or exception text.
      recent.unshift({
        at:Date.now(),id:res.getHeader("X-Request-ID"),method:req.method,
        route:typeof req.route?.path==="string" ? req.route.path : res.locals.featureRoute || null,
        status:res.writableFinished ? res.statusCode : null,
        ms:Math.round(performance.now()-started)
      });
      if (recent.length>20) recent.pop();
    });
    next();
  });
  function off(route) {
    return (_req,res)=>{
      res.locals.featureRoute=route;
      res.status(503).json({error:"Recurso desativado nesta instância."});
    };
  }
  if (!flags.assistant) app.use("/api/assistant",off("/api/assistant"));
  if (!flags.calls) app.use("/api/calls",off("/api/calls"));
  if (!flags.signup) app.post("/api/auth/register",off("/api/auth/register"));
  let contract;
  app.get("/api/openapi.json",auth,(_req,res)=>res.json(contract??=openapi(app,flags)));
  app.get("/api/ready",(_req,res)=>{
    try {
      if (!db.open||!db.prepare("SELECT 1 FROM schema_migrations LIMIT 1").get()) throw Error();
      res.json({ok:true});
    } catch {res.status(503).json({ok:false});}
  });
  app.get("/api/operations",auth,(req,res)=>{
    if (req.account.account_role!=="dev") return res.sendStatus(403);
    res.json({...stats,flags,uptimeSeconds:Math.floor(process.uptime()),rssBytes:process.memoryUsage().rss,
      loopP99ms:Math.round(delay.percentile(99)/1e6),apiErrors:stats.errors+stats.interrupted,
      errors:stats.errors+stats.interrupted,serverErrors:stats.errors,recent});
  });
}
