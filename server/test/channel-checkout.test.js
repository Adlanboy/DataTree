import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const config = {
  NODE_ENV:"test", DATATREE_COMMERCE_SANDBOX:"1", CLIENT_ORIGIN:"http://localhost:5173",
  DATATREE_STRIPE_PLUS_CENTS:"1500", DATATREE_STRIPE_BUSINESS_CENTS:"3500", DATATREE_STRIPE_5GIB_CENTS:"550",
  DATATREE_STRIPE_TEST_KEY:"sk_test_"+randomUUID().replaceAll("-",""),
};
test("checkout privado de canal, confirmação única e revogação durante o pagamento de teste",async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"dt-transaction-"));
  Object.assign(process.env,config,{DATATREE_STRIPE_CREATOR_PASSES:"1",DATA_DIR:path.join(root,"data"),UPLOAD_DIR:path.join(root,"files"),
    DATATREE_USE_LOCAL_ENV:"false",SEED_DEMO:"false",REDIS_URL:"",DATATREE_S3_ENABLED:"0",DATATREE_FCM_CREDENTIALS:"",
    JWT_SECRET:randomUUID()});
  const {app,db,closeEvents}=await import("../src/server.js");
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.close();closeEvents();db.close();rmSync(root,{recursive:true,force:true});});
  await once(server,"listening");
  const api="http://127.0.0.1:"+server.address().port+"/api";
  const localFetch=globalThis.fetch;
  const route="/spaces";
  async function call(user,path="",method="GET",body,expected=method==="GET"?200:204) {
    const res=await localFetch(api+route+path,{method,headers:{authorization:"Bearer "+user.token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    assert.equal(res.status,expected,path+" "+res.status);
    if (res.headers.get("Content-Type")?.includes("json")) return res.json();
  }
  const register=async username=>(await localFetch(api+"/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username,name:username,email:username+"@example.org",password:randomUUID()})})).json();
  const owner=await register("owner"),viewer=await register("viewer"),other=await register("other");
  await call(owner,"/account/creator","PUT");
  const {id}=await call(owner,"","POST",{kind:"channel",name:"Aulas",public:true},201);
  const room="/"+id,routePass=room+"/subscription",price=routePass+"/price";
  const read=()=>call(viewer,room);
  const offer={creatorId:owner.user.id,cents:1250};
  const start=async()=>{
    await call(viewer,routePass,"PUT",offer);
    const {channelCheckout,entries}=await read();
    assert.equal(entries.length,0);
    assert.equal(channelCheckout.order.started,false);
    return routePass+"/checkout/"+channelCheckout.order.id;
  };
  await call(viewer,room+"/membership","PUT");
  await call(other,room+"/membership","PUT");
  await call(owner,price,"PUT",{cents:1250});
  await call(owner,room+"/entries","POST",{kind:"premium",text:"Teste exclusivo"},201);
  let session,hold,override={},requests=0;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requests++;
    if(options.method==="POST") {
      const ref=options.body.get("client_reference_id");
      const sid="cs_test_"+randomUUID().replaceAll("-","");
      assert.equal(options.headers["Idempotency-Key"],ref);
      assert.equal(options.body.get("line_items[0][price_data][unit_amount]"),"1250");
      for(const value of [id,owner.user.id,viewer.user.id,"Aulas","@example.org"])
        assert.ok(!decodeURIComponent(String(options.body)).includes(value));
      session={client_reference_id:ref,amount_total:1250,id:sid,mode:"payment",livemode:false,
        currency:"brl",payment_status:"unpaid",status:"open",url:"https://checkout.stripe.com/c/pay/"+sid};
      return Response.json(session);
    }
    assert.ok(url.endsWith("/"+session.id));
    if(hold) await hold();
    return Response.json({...session,payment_status:"paid",status:"complete",...override});
  });
  await call(viewer,routePass,"PUT",{...offer,cents:0},409);
  const order=await start(),verify=order+"/verify";
  const dashboard=async account=>(await call(account,"/account?passes=1")).passes;
  const pendingOrders=async account=>(await dashboard(account))?.pending;
  const onlyOrder=async started=>{
    const current=(await read()).channelCheckout.order;
    assert.deepEqual(await pendingOrders(viewer),[{id,name:"Aulas",owner:"owner",cents:1250,
      expiresAt:new Date(current.deadline).toISOString(),started}]);
  };
  await onlyOrder(false);
  assert.equal((await call(viewer,"/account")).passes,undefined);
  for (const person of [owner,other]) assert.equal(await pendingOrders(person),undefined);
  assert.equal((await call(other,room)).channelCheckout.order,undefined);
  await call(other,verify,"POST",null,409);
  await call(viewer,routePass,"PUT",offer,409);
  assert.equal(requests,0);
  assert.equal((await call(viewer,verify,"POST",null,200)).url,session.url);
  const opened=await read();
  assert.ok(opened.channelCheckout.order.started);
  await onlyOrder(true);
  assert.equal(requests,1);
  assert.equal(opened.entries.length,0);
  assert.ok(!JSON.stringify(opened).includes(session.id));
  for(override of [{livemode:true},{amount_total:1},{client_reference_id:randomUUID()}])
    await call(viewer,verify,"POST",null,503);
  override={};
  assert.equal((await read()).entries.length,0);
  await call(viewer,verify,"POST");
  const subscribed=await read();
  assert.equal(subscribed.entries.length,1);
  assert.equal(await pendingOrders(viewer),undefined);
  assert.equal(subscribed.subscribedCents,1250);
  await call(viewer,verify,"POST",null,409);
  await call(viewer,routePass,"PUT",offer,409);
  await call(viewer,routePass,"DELETE");
  const next=await start();
  await call(viewer,next+"/verify","POST",null,200);
  const begun=Promise.withResolvers(),release=Promise.withResolvers();
  hold=()=>{begun.resolve();return release.promise;};
  const pending=call(viewer,next+"/verify","POST",null,409);
  await begun.promise;
  try {
    await call(owner,price,"PUT",{cents:1400});
    await call(owner,price,"PUT",{cents:1250});
  } finally {release.resolve();}
  await pending;
  assert.equal(await pendingOrders(viewer),undefined);
  assert.equal((await read()).entries.length,0);
  const cancelled=await start();
  await call(viewer,cancelled,"DELETE");
  assert.equal(await pendingOrders(viewer),undefined);
  const latest=await start();
  await call(viewer,cancelled,"DELETE");
  assert.ok(latest.endsWith((await read()).channelCheckout.order.id));
  await call(viewer,room+"/membership","DELETE");
  await call(viewer,room+"/membership","PUT");
  assert.equal((await read()).channelCheckout.order,undefined);
  await start();
  db.prepare("UPDATE channel_test_orders SET deadline=0").run();
  assert.equal((await read()).channelCheckout.order,undefined);
  assert.equal(await pendingOrders(viewer),undefined);
  await start();
  process.env.NODE_ENV="production";
  try {
    await call(viewer,routePass,"PUT",offer,404);
    assert.equal((await read()).channelCheckout,undefined);
    assert.equal(await dashboard(viewer),undefined);
  } finally {process.env.NODE_ENV="test";}
});
