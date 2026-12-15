import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stripeTestConfig } from "../src/stripe-checkout.js";
import { storageLimit } from "../src/plans.js";

const config = {
  NODE_ENV:"test", DATATREE_COMMERCE_SANDBOX:"1", CLIENT_ORIGIN:"http://localhost:5173",
  DATATREE_STRIPE_PLUS_CENTS:"1500", DATATREE_STRIPE_BUSINESS_CENTS:"3500", DATATREE_STRIPE_5GIB_CENTS:"550",
  DATATREE_STRIPE_TEST_KEY:"sk_test_"+randomUUID().replaceAll("-",""),
};
test("checkout nunca reconhece uma chave live e exige o sandbox e preços explícitos",()=>{
  assert.equal(stripeTestConfig({...config,NODE_ENV:"production"}),null);
  assert.equal(stripeTestConfig({...config,DATATREE_COMMERCE_SANDBOX:"0"}),null);
  assert.equal(stripeTestConfig({...config,DATATREE_STRIPE_TEST_KEY:""}),null);
  assert.throws(()=>stripeTestConfig({...config,DATATREE_STRIPE_TEST_KEY:"sk_live_"+randomUUID()}));
  assert.throws(()=>stripeTestConfig({...config,CLIENT_ORIGIN:"http://example.org"}));
  assert.throws(()=>stripeTestConfig({...config,DATATREE_STRIPE_5GIB_CENTS:"-1"}));
});

test("sessão de teste, perda de resposta, isolamento, cancelamento e concessão com expiração",async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"dt-transaction-"));
  Object.assign(process.env,config,{DATA_DIR:path.join(root,"data"),UPLOAD_DIR:path.join(root,"files"),
    DATATREE_USE_LOCAL_ENV:"false",SEED_DEMO:"false",REDIS_URL:"",DATATREE_S3_ENABLED:"0",DATATREE_FCM_CREDENTIALS:"",
    JWT_SECRET:randomUUID()});
  const {app,db,closeEvents}=await import("../src/server.js");
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.close();closeEvents();db.close();rmSync(root,{recursive:true,force:true});});
  await once(server,"listening");
  const api="http://127.0.0.1:"+server.address().port+"/api";
  const localFetch=globalThis.fetch;
  const route="/spaces/account";
  async function call(user,path="",method="GET",body,expected=200) {
    const res=await localFetch(api+route+path,{method,headers:{authorization:"Bearer "+user.token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    assert.equal(res.status,expected,path+" "+res.status);
    if (res.headers.get("Content-Type")?.includes("json")) return res.json();
  }
  const register=async username=>(await localFetch(api+"/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username,name:username,email:username+"@example.org",password:randomUUID()})})).json();
  const a=await register("owner"),b=await register("visitor");
  const limit=()=>storageLimit(db,a.user.id)/1024**3;
  let attempt=0, mismatch={},paid=false,defer,started;
  const requests=[];
  let sid="cs_test_"+randomUUID().replaceAll("-","");
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requests.push([url,options]);
    if(++attempt===1) throw Error("network");
    if(defer){started(); await defer;}
    return Response.json({id:sid,livemode:false,mode:"payment",amount_total:2050,currency:"brl",
      client_reference_id:reference,status:paid?"complete":"open",payment_status:paid?"paid":"unpaid",
      url:"https://checkout.stripe.com/c/pay/"+sid,...mismatch});
  });
  const choice={plan:"plus",extraGiB:5};
  await call(a,"/plan","PUT",choice,409);
  await call(a,"/checkout","POST",{...choice,cents:1},204);
  const order=(await call(a)).checkout.order;
  let reference=order.id;
  const pathOf=()=>"/checkout/"+reference;
  const verify=(user,status)=>call(user,pathOf()+"/verify","POST",{paid:true},status);
  await verify(b,404);
  assert.equal(requests.length,0);
  assert.equal(order.cents,2050);
  await verify(a,503);
  await verify(a,200);
  assert.equal(requests.length,2);
  assert.equal(requests[0][0],"https://api.stripe.com/v1/checkout/sessions");
  assert.equal(requests[0][1].headers["Idempotency-Key"],reference);
  assert.equal(requests[1][1].headers["Idempotency-Key"],reference);
  const data=requests[0][1].body;
  assert.equal(data.get("line_items[0][price_data][unit_amount]"),"2050");
  assert.equal(data.get("success_url"),config.CLIENT_ORIGIN+"/?space=account");
  assert(!data.toString().includes(a.user.id));
  assert.equal(limit(),1);
  paid=true;
  for (const invalid of [{livemode:true},{amount_total:1},{client_reference_id:"wrong"},{currency:"usd"}]) {
    mismatch=invalid;await verify(a,503);
    assert.equal(limit(),1);
  }
  mismatch={};
  await verify(a,204);
  assert.equal(requests.at(-1)[1].method,"GET");
  assert.equal(limit(),15);
  const until=(await call(a)).checkout.order.deadline;
  await verify(a,204);
  assert.equal((await call(a)).checkout.order.deadline,until);
  await call(b,pathOf(),"DELETE",null,204);
  assert.equal(limit(),15);
  process.env.NODE_ENV="production";
  assert.equal(limit(),1);
  assert.equal((await call(a)).checkout,null);
  process.env.NODE_ENV="test";
  db.prepare("UPDATE stripe_test_orders SET deadline=0 WHERE id=?").run(reference);
  assert.equal(limit(),1);
  await verify(a,404);

  // Cancel while awaiting a provider response. The late answer cannot grant storage.
  paid=false;
  await call(b,"/checkout","POST",choice,204);
  reference=(await call(b)).checkout.order.id;
  sid="cs_test_"+randomUUID().replaceAll("-","");
  await verify(b,200);
  paid=true;
  let release;
  defer=new Promise(resolve=>{release=resolve;});
  const pending=new Promise(resolve=>{started=resolve;});
  const result=verify(b,409);
  await pending;
  await call(b,pathOf(),"DELETE",null,204);
  release();
  await result;
  assert.equal((await call(b)).plan,"free");
});
