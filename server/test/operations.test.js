import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import express from "express";
import {installOperations} from "../src/operations.js";
import {installTransport} from "../src/security/transport.js";

test("operação restringe métricas, limita histórico e omite valores privados de falhas",async t=>{
  const app=express();
  const logs=[];
  t.mock.method(console,"log",line=>logs.push(JSON.parse(line)));
  Object.assign(process.env,{DATATREE_CALLS:"0",DATATREE_REGISTRATION:"0",DATATREE_ASSISTANT:"0",ACCESS_LOG:"1"});
  installTransport(app);
  installOperations(app,{},(req,res,next)=>{
    req.account={account_role:req.get("X-Test-Role")};
    next();
  });
  app.get("/api/assistant/history",(_req,res)=>res.json([]));
  app.post("/api/calls/:id/:action",(_req,res)=>res.sendStatus(204));
  app.get("/api/failure/:id",(_req,res)=>res.sendStatus(500));
  app.get("/api/large",(_req,res)=>res.json({data:"abc".repeat(4000)}));
  app.get("/api/auth/sensitive",(_req,res)=>res.json({data:"abc".repeat(4000)}));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.closeAllConnections();server.close();});
  await once(server,"listening");
  const get=(path,method="GET",role="dev")=>fetch("http://127.0.0.1:"+server.address().port+"/api"+path,{
    method,headers:{"X-Test-Role":role,"Accept-Encoding":"gzip",Authorization:"Bearer secret_fixture"}
  });
  assert.equal((await get("/operations","GET","staff")).status,403);
  assert.equal((await get("/auth/register","POST")).status,503);
  assert.equal((await get("/calls/secret_fixture/start","POST")).status,503);
  assert.equal((await get("/assistant/history")).status,503);
  const contract=await (await get("/openapi.json")).json();
  assert.ok(contract.paths["/api/failure/{id}"]);
  for (const url of ["/api/auth/register","/api/calls/{id}/{action}","/api/assistant/history"])
    assert.equal(contract.paths[url],undefined);
  assert.deepEqual((await (await get("/openapi.json")).json()).paths,contract.paths);
  const large=await get("/large");
  assert.equal(large.headers.get("content-encoding"),"gzip");
  assert.equal((await large.json()).data.length,12000);
  assert.equal((await get("/auth/sensitive")).headers.get("content-encoding"),null);
  let id;
  for(let i=0;i<21;i++) {
    const failure=await get("/failure/secret_fixture?city=secret_fixture");
    assert.equal(failure.status,500);
    id=failure.headers.get("x-request-id");
    await failure.text();
  }
  const metrics=await (await get("/operations")).json();
  assert.deepEqual(metrics.flags,{signup:false,calls:false,assistant:false});
  assert.equal(metrics.serverErrors,24);
  assert.equal(metrics.recent.length,20);
  assert.equal(metrics.recent[0].id,id);
  assert.ok(logs.some(log=>log.id===id && log.route==="/api/failure/:id" && log.status===500 && log.event==="api_request"));
  assert.ok(!JSON.stringify([metrics,logs]).includes("secret_fixture"));
});
