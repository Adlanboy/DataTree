import {randomBytes} from "node:crypto";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtempSync,rmSync} from "node:fs";
import express from "express";

// Independent of the production pilot. Never accept a data path or payment key.
if (!process.send || process.env.NODE_ENV!=="test") throw Error("Exige o executor de testes.");
const lab=process.argv[2];
if (!["commerce","checkout","root-local","mail","edge","speech","identity"].includes(lab)) throw Error("Laboratório inválido.");
const directory=mkdtempSync(join(tmpdir(),"dt-"+lab+"-"));
process.on("exit",()=>rmSync(directory,{recursive:true,force:true,maxRetries:3}));
Object.assign(process.env,{DATA_DIR:join(directory,"data"),UPLOAD_DIR:join(directory,"uploads"),
  JWT_SECRET:randomBytes(48).toString("hex"),SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",
  DATATREE_COMMERCE_SANDBOX:lab==="commerce"?"1":"0"});
if(lab==="checkout") {
  Object.assign(process.env,{DATATREE_COMMERCE_SANDBOX:"1",DATATREE_STRIPE_CREATOR_PASSES:"1",
    DATATREE_STRIPE_PLUS_CENTS:"1500",DATATREE_STRIPE_BUSINESS_CENTS:"3500",DATATREE_STRIPE_5GIB_CENTS:"550",
    DATATREE_STRIPE_TEST_KEY:"sk_test_"+randomBytes(20).toString("hex")});
  // This private child has no external provider. Only the parent can settle its order.
  const endpoint="https://api.stripe.com/v1/checkout/sessions";
  let record;
  globalThis.fetch=async(url,{method,body})=>{
    if(method==="POST" && url===endpoint && !record) {
      const id="cs_test_"+randomBytes(16).toString("hex");
      record={id,mode:"payment",currency:"brl",livemode:false,status:"open",payment_status:"unpaid",
        amount_total:Number(body.get("line_items[0][price_data][unit_amount]")),
        client_reference_id:body.get("client_reference_id"),url:"https://checkout.stripe.com/c/pay/"+id};
    } else if(!record || method!=="GET" || url!==endpoint+"/"+record.id) throw Error("Pedido inesperado");
    return Response.json(record);
  };
  process.once("message",event=>{
    if(event!=="settle" || !record) throw Error("Pedido inexistente");
    Object.assign(record,{status:"complete",payment_status:"paid"});
    process.send("settled");
  });
}
if(lab==="root-local") Object.assign(process.env,{
  ROOT_AI_URL:"http://127.0.0.1:18887/v1",ROOT_AI_MODEL:"qwen-local",ROOT_AI_PROTOCOL:"openai",ROOT_AI_KEY:"",ROOT_AI_STRUCTURED:"1",ROOT_AI_IMAGE_MODE:"geometry"
});
if(lab==="speech") Object.assign(process.env,{ROOT_AI_URL:"http://127.0.0.1:18888/v1",ROOT_AI_MODEL:"whisper",
  ROOT_AI_AUDIO_MODEL:"tiny.en",DATATREE_FFMPEG:"1"});
if(lab==="identity") process.env.IDENTITY_PROVIDER="https://verify.example.test/verify";
if(lab==="edge") process.env.DATATREE_PUBLIC_MEDIA_EDGE="1";
if(lab==="mail") {
  const port=Number(process.argv[3]);
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error("Porta local inválida.");
  Object.assign(process.env,{SMTP_URL:"smtps://127.0.0.1:"+port,MAIL_FROM:"datatree@example.invalid"});
}
const {app,db,bindLive,closeEvents}=await import("../src/server.js");
// Only the parent test process can provision a reviewer in the disposable DB.
if(lab==="root-local") process.once("message",({reviewer})=>{
  const result=db.prepare("UPDATE users SET account_role='staff' WHERE id=?").run(reviewer);
  process.send({reviewerCreated:result.changes===1});
});
const root=express();
root.use(app,express.static(fileURLToPath(new URL("../../client/dist/",import.meta.url))));
const server=root.listen(0,"127.0.0.1");
bindLive(server);
process.once("disconnect",()=>{
  closeEvents();
  server.closeAllConnections();
  server.close(()=>{db.close();process.exit(0);});
});
await once(server,"listening");
process.send("http://127.0.0.1:"+server.address().port);
