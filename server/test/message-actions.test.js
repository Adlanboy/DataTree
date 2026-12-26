import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { mediaBytes } from "../test-helpers/media.js";

const folder = fs.mkdtempSync(path.join(os.tmpdir(),"chat-actions-"));
process.env.DATA_DIR = path.join(folder,"data");
process.env.UPLOAD_DIR = path.join(folder,"files");
process.env.DATATREE_USE_LOCAL_ENV = "false";
process.env.SEED_DEMO = "false";
process.env.DATATREE_TURN_URL = "turn:relay.example.org:3478?transport=tcp";
process.env.DATATREE_TURN_SECRET = randomBytes(32).toString("hex");
delete process.env.DATATREE_STUN_URL;
let url, server, db, a, b, c;
async function call(person,route,method="GET",body,headers={}) {
  if (person) headers.Authorization = "Bearer "+person.token;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"]="application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(url+"/api"+route,{method,headers,body});
  const data = response.status===204 ? null : response.headers.get("content-type")?.includes("json") ?
    await response.json() : Buffer.from(await response.arrayBuffer());
  return {status:response.status,data,headers:response.headers};
}
async function register(username) {
  const {data,status} = await call(null,"/auth/register","POST",{
    username,name:username,email:username+"@example.com",password:randomBytes(16).toString("hex"),
  });
  assert.equal(status,201);
  return {id:data.user.id,token:data.token};
}
before(async () => {
  const service = await import("../src/server.js");
  db=service.db;
  server=service.app.listen(0,"127.0.0.1");
  await new Promise((resolve,reject) => server.once("listening",resolve).once("error",reject));
  url="http://127.0.0.1:"+server.address().port;
  a=await register("ana_chat");
  b=await register("bia_chat");
  c=await register("caio_chat");
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  db?.close();
  fs.rmSync(folder,{recursive:true,force:true});
});
const key = () => randomBytes(16).toString("hex");
const send = (from,to,text,extra) => call(from,"/messages","POST",{to:to.id,text,...extra});
const update = (person,id,action,value) => call(person,"/messages/item/"+id,"PATCH",{action,value});
const history = async (person,other) => (await call(person,"/messages/"+other.id)).data;
async function checkPreview(viewer,contact,expectedKind,expectedText) {
  const row=(await call(viewer,"/conversations")).data.find(item=>item.id===contact.id);
  assert.deepEqual([row.lastKind,row.lastText],[expectedKind,expectedText]);
  for (const field of ["body_sealed","message_id","sender_id","receiver_id"]) assert.ok(!Object.hasOwn(row,field));
}
const consume = (person,id) => call(person,"/messages/once/"+id+"/consume","POST");
async function once(type, token=key(), bytes=mediaBytes[type],caption="Legenda") {
  const form=new FormData();
  form.set("file",new Blob([bytes],{type}),"captura."+type.split("/")[1]);
  form.set("to",b.id);
  form.set("once","1");
  form.set("text",caption);
  return call(a,"/messages/upload","POST",form,{"X-Upload-Key":token});
}
for (const type of ["image/png","audio/wav","video/mp4"]) {
  test("uso único "+type+" só autoriza uma leitura mesmo em concorrência",async () => {
    const idempotency=key();
    const {data,status}=await once(type,idempotency);
    assert.equal(status,201);
    assert.equal(data.once.kind,type.split("/")[0]);
    assert.equal(data.once.consumed,false);
    assert.equal(data.attachment,undefined);
    assert.equal((await once(type,idempotency)).data.id,data.id);
    assert.equal((await call(a,"/files")).data.length,0);
    assert.equal((await call(b,"/messages/attachments/"+data.id+"/download")).status,404);
    assert.equal((await consume(null,data.id)).status,401);
    assert.equal((await consume(c,data.id)).status,404);
    assert.equal((await consume(a,data.id)).status,404);
    await checkPreview(b,a,"text","Legenda");
    const opens=await Promise.all([consume(b,data.id),consume(b,data.id),consume(b,data.id)]);
    assert.deepEqual(opens.map((item) => item.status).sort(),[200,404,404]);
    const result=opens.find((item) => item.status===200);
    assert.ok(result.data.length>0);
    assert.match(result.headers.get("cache-control"),/no-store/);
    assert.equal(result.headers.get("content-type"),type);
    assert.equal((await history(b,a)).at(-1).once.consumed,true);
    assert.equal((await consume(b,data.id)).status,404);
    assert.deepEqual(fs.readdirSync(path.join(process.env.UPLOAD_DIR,".chat-once")),[]);
  });
}
test("prévia distingue um anexo sem legenda de texto idêntico ao aviso",async () => {
  const {data,status}=await once("image/png",key(),mediaBytes["image/png"],"");
  assert.equal(status,201);
  await checkPreview(b,a,"attachment","Enviou um anexo");
  assert.equal((await update(a,data.id,"delete")).status,200);
  assert.equal((await send(a,b,"Enviou um anexo")).status,201);
  await checkPreview(b,a,"text","Enviou um anexo");
});
test("mídia inválida, expirada, bloqueada e retirada",async () => {
  assert.equal((await once("audio/wav",key(),"invalid")).status,400);
  const expired=(await once("image/png")).data.id;
  db.prepare("UPDATE chat_once SET expires=0 WHERE message_id=?").run(expired);
  assert.equal((await consume(b,expired)).status,404);
  const blocked=(await once("image/png")).data.id;
  await call(b,"/messages/blocks/"+a.id,"PUT");
  assert.equal((await consume(b,blocked)).status,404);
  await call(b,"/messages/blocks/"+a.id,"DELETE");
  assert.equal((await update(a,blocked,"delete")).status,200);
  assert.equal((await consume(b,blocked)).status,404);
});
test("edição, reações, marcadores privados e remoção respeitam a dupla",async () => {
  const {data:{id}}=await send(a,b,"Inicial");
  const stored=()=>db.prepare("SELECT text,body_sealed FROM messages WHERE id=?").get(id);
  const initial=stored();
  assert.equal(initial.text,"");
  assert.ok(initial.body_sealed && !initial.body_sealed.includes("Inicial"));
  assert.equal((await update(c,id,"favorite",true)).status,404);
  assert.equal((await update(b,id,"edit","Não")).status,404);
  assert.equal((await update(a,id,"edit","Revista")).data.text,"Revista");
  assert.equal(stored().text,"");
  assert.notEqual(stored().body_sealed,initial.body_sealed);
  assert.equal((await call(b,"/conversations")).data.find(row=>row.id===a.id).lastText,"Revista");
  assert.equal((await update(b,id,"reaction","texto livre")).status,400);
  assert.equal((await update(b,id,"reaction","👍")).status,200);
  for (const action of ["favorite","pinned"]) assert.ok((await update(b,id,action,true)).data[action]);
  assert.equal((await call(b,"/messages/"+a.id+"/marked")).data.at(0).text,"Revista");
  assert.equal((await call(a,"/messages/"+b.id+"/marked")).data.length,0);
  const sent=(await history(a,b)).at(-1);
  assert.equal(sent.favorite,undefined);
  assert.ok(!Object.hasOwn(sent,"body_sealed"));
  assert.deepEqual(sent.reactions,["👍"]);
  assert.equal((await update(b,id,"delete")).status,404);
  assert.ok((await update(b,id,"hide",true)).data.removed);
  await checkPreview(b,a,"removed","Mensagem removida");
  await checkPreview(a,b,"text","Revista");
  assert.equal((await history(b,a)).at(-1).text,undefined);
  assert.equal((await history(a,b)).at(-1).text,"Revista");
  assert.equal((await call(b,"/messages/"+a.id+"/original/"+id)).status,404);
  assert.deepEqual((await call(b,"/messages/"+a.id+"/search","POST",{query:"Revista"})).data.matches,[]);
  assert.deepEqual((await call(c,"/messages/"+a.id+"/refresh","POST",{ids:[id]})).data,[]);
  assert.ok((await update(a,id,"delete")).data.removed);
  assert.deepEqual(stored(),{text:"",body_sealed:null});
  assert.equal((await history(a,b)).at(-1).text,undefined);
});
test("arquivamento, papel de parede, presença opcional, entrega e leitura",async () => {
  assert.equal((await call(a,"/conversations/"+b.id+"/view","PATCH",{archived:true,wallpaper:"grid"})).status,204);
  assert.equal((await call(a,"/conversations")).data[0].wallpaper,"grid");
  assert.equal((await call(a,"/conversations")).data[0].archived,true);
  assert.equal((await call(b,"/conversations")).data[0].archived,false);
  const activity=() => call(b,"/messages/activity/"+a.id,"PUT",{mode:"recording"});
  const status=async () => (await call(a,"/messages/permissions/"+b.id)).data.activity;
  await activity();
  assert.equal(await status(),undefined);
  await call(b,"/me/message-privacy","PATCH",{policy:"everyone",activity:true,receipts:false});
  await activity();
  assert.equal((await status()).mode,"recording");
  await send(a,b,"Teste");
  await call(b,"/conversations");
  assert.ok((await history(a,b)).at(-1).delivered_at);
  await history(b,a);
  assert.equal((await history(a,b)).at(-1).read_at,null);
  await call(b,"/me/message-privacy","PATCH",{policy:"everyone",activity:false,receipts:true});
  assert.equal(await status(),undefined);
  await send(a,b,"Nova mensagem");
  await history(b,a);
  assert.ok((await history(a,b)).at(-1).read_at);
});
test("autorização, consentimento bilateral e encerramento da sinalização WebRTC",async () => {
  const invite=(to) => call(a,"/calls","POST",{to,kind:"video"});
  assert.equal((await invite(c.id)).status,403);
  const {data:{id,iceServers},status}=await invite(b.id);
  assert.deepEqual(iceServers,[]);
  assert.equal(status,201);
  const path="/calls/"+id+"/";
  assert.equal((await call(c,"/calls")).data,null);
  assert.equal((await call(c,path+"accept","POST")).status,404);
  assert.equal((await call(a,path+"accept","POST")).status,409);
  assert.equal((await call(a,path+"offer","POST",{sdp:"v=0"})).status,409);
  const accepted=await call(b,path+"accept","POST");
  assert.equal(accepted.status,200);
  const callee=accepted.data.iceServers[0];
  assert.equal(callee.urls,process.env.DATATREE_TURN_URL);
  assert.deepEqual((await call(b,"/calls")).data.iceServers,[callee]);
  assert.notEqual((await call(a,"/calls")).data.iceServers[0].username,callee.username);
  assert.equal((await call(a,path+"offer","POST",{sdp:"v=0"})).status,200);
  assert.equal((await call(b,"/calls")).data.description.type,"offer");
  assert.equal((await call(b,path+"answer","POST",{sdp:"v=0"})).status,200);
  assert.equal((await call(a,"/calls")).data.description.type,"answer");
  assert.equal((await call(c,path+"end","POST")).status,404);
  await call(b,"/messages/blocks/"+a.id,"PUT");
  assert.equal((await call(a,"/calls")).data,null);
  await call(b,"/messages/blocks/"+a.id,"DELETE");
});
test("autoconversa, expiração e agendamento com cancelamento privado e revalidação",async () => {
  const saved=await send(c,c,"Anotação");
  assert.equal((await history(c,c)).at(-1).id,saved.data.id);
  const temporary=(await send(a,b,"Temporária",{ttl:60})).data;
  assert.ok(temporary.expires_at);
  db.prepare("UPDATE messages SET expires_at='2001-01-01' WHERE id=?").run(temporary.id);
  assert.ok((await history(b,a)).at(-1).removed);
  const schedule="/messages/"+b.id+"/schedule";
  const sendAt=new Date(Date.now()+6500).toISOString();
  const enqueue=(from,text,requestKey=key()) => call(from,schedule,"POST",{text,sendAt},{"X-Message-Key":requestKey});
  assert.equal((await enqueue(a,"Cancelar")).status,204);
  const route="/messages/schedule/"+(await call(a,schedule)).data[0].id;
  assert.equal((await call(c,route,"DELETE")).status,404);
  assert.equal((await call(a,route,"DELETE")).status,204);
  const receipt=key();
  const accepted=await Promise.all([enqueue(a,"Entregar",receipt),enqueue(a,"Entregar",receipt)]);
  assert.deepEqual(accepted.map(r=>r.status),[204,204]);
  assert.equal((await enqueue(a,"Outra",receipt)).status,409);
  const pending=(await call(a,schedule)).data;
  assert.equal(pending.length,1);
  assert.equal(pending[0].text,"Entregar");
  assert.deepEqual(Object.keys(pending[0]).sort(),["failed","id","send_at","text"]);
  assert.deepEqual((await call(b,"/messages/"+a.id+"/schedule")).data,[]);
  const row=db.prepare("SELECT * FROM chat_schedule WHERE sender_id=?").get(a.id);
  assert.equal(row.text,"");
  assert.ok(row.sealed && !row.sealed.includes("Entregar"));
  const tamperedKey=key();
  await enqueue(a,"Não entregar",tamperedKey);
  db.prepare("UPDATE chat_schedule SET send_at='2001-01-01', text='ignorar' WHERE client_key=?").run(tamperedKey);
  const broken=(await call(a,schedule)).data[0];
  assert.equal(broken.text,"");
  assert.equal(broken.failed,1);
  await enqueue(c,"Recusar");
  await call(b,"/messages/blocks/"+c.id,"PUT");
  for (let tries=0;tries<140;tries++) {
    if (!db.prepare("SELECT 1 FROM chat_schedule WHERE failed=0").get()) break;
    await new Promise((resolve) => setTimeout(resolve,100));
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM chat_schedule WHERE failed=0").get().n,0);
  assert.equal(db.prepare("SELECT failed FROM chat_schedule WHERE client_key=?").get(tamperedKey).failed,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM messages WHERE id=?").get(broken.id).n,0);
  assert.equal((await history(b,a)).at(-1).text,"Entregar");
  assert.equal((await call(c,schedule)).data[0].failed,1);
  assert.equal((await history(b,c)).length,0);
});
test("contrato de envelopes não aceita chaves privadas, texto aberto ou edição posterior",async () => {
  // Only API shape is tested here. Real key verification runs in chat-keys.test.js.
  const armored = (kind,payload) => "-----BEGIN PGP "+kind+"-----\n\n"+payload+"\n-----END PGP "+kind+"-----";
  const publish = (person,publicKey) => call(person,"/me/chat-key","PUT",{publicKey});
  assert.equal((await publish(a,armored("PRIVATE KEY BLOCK","QQ=="))).status,400);
  assert.equal((await publish(a,armored("PUBLIC KEY BLOCK","QQ=="))).status,204);
  assert.equal((await publish(a,armored("PUBLIC KEY BLOCK","TQ=="))).status,409);
  assert.equal((await publish(b,armored("PUBLIC KEY BLOCK","Qg=="))).status,204);
  const route="/messages/"+b.id+"/sealed";
  const nonce=key();
  assert.equal((await call(a,route,"POST",{nonce,ciphertext:"Título privado"})).status,400);
  const envelope={nonce,ciphertext:armored("MESSAGE","Qg==")};
  const result=await call(a,route,"POST",envelope);
  assert.equal(result.status,201);
  assert.equal((await call(a,route,"POST",envelope)).data.id,result.data.id);
  const {id}=result.data;
  assert.equal((await update(a,id,"edit","Outro texto")).status,400);
  assert.equal(db.prepare("SELECT text FROM messages WHERE id=?").get(id).text,"");
  await checkPreview(b,a,"sealed","Mensagem protegida");
  assert.deepEqual((await history(b,a)).at(-1).sealed,envelope);
  assert.ok(!(await history(c,a)).some((row) => row.id===id));
  assert.ok((await update(a,id,"delete")).data.removed);
  assert.equal(db.prepare("SELECT ciphertext FROM chat_sealed WHERE message_id=?").get(id).ciphertext,null);
});
test("solicitações exigem aceite do destinatário e respeitam bloqueios",async () => {
  const target=await register("solicitacoes");
  const prefs=await call(target,"/me/message-privacy","PATCH",{policy:"requests"});
  assert.equal(prefs.data.policy,"requests");
  const request="/messages/requests/"+target.id;
  const receive="/me/chat-requests";
  assert.equal((await send(a,target,"aguarda")).status,403);
  assert.equal((await call(a,request,"PUT")).data.request,"pending");
  assert.equal((await call(target,receive)).data[0].id,a.id);
  assert.deepEqual((await call(c,receive)).data,[]);
  assert.equal((await call(c,receive+"/"+a.id,"PATCH",{state:"accepted"})).status,404);
  assert.equal((await call(target,receive+"/"+a.id,"PATCH",{state:"accepted"})).status,204);
  assert.equal((await send(a,target,"autorizada")).status,201);
  await call(target,"/messages/blocks/"+a.id,"PUT");
  assert.equal((await send(a,target,"bloqueada")).status,403);
  assert.equal((await call(a,request,"PUT")).status,403);
  await call(c,request,"PUT");
  await call(target,receive+"/"+c.id,"PATCH",{state:"denied"});
  assert.equal((await send(c,target,"recusada")).status,403);
});
test("denúncia depende do destinatário, não expõe conversa e gera ação auditável",async () => {
  const staff=await register("chatstaff");
  db.prepare("UPDATE users SET account_role='staff' WHERE id=?").run(staff.id);
  const {data:{id}}=await send(a,b,"Texto sigiloso");
  const route="/messages/item/"+id+"/report";
  const report={details:"Spam",includeText:false};
  assert.equal((await call(c,route,"POST",report)).status,404);
  assert.equal((await call(a,route,"POST",report)).status,404);
  assert.equal((await call(b,route,"POST",report)).status,204);
  const queue="/moderation/chat-reports";
  assert.equal((await call(c,queue)).status,403);
  const {data:rows}=await call(staff,queue);
  assert.equal(rows.length,1);
  assert.equal(rows[0].excerpt,null);
  assert.equal(rows[0].details,"Spam");
  assert.equal(rows[0].sealed,undefined);
  const stored=()=>db.prepare("SELECT * FROM chat_reports WHERE message_id=?").get(id);
  assert.equal(stored().details,"");
  assert.ok(stored().sealed);
  assert.ok(!JSON.stringify(rows).includes(b.id));
  const resolve=queue+"/"+rows[0].id;
  assert.equal((await call(staff,resolve,"POST",{action:"remove",reason:""})).status,400);
  assert.equal((await call(staff,resolve,"POST",{action:"remove",reason:"Spam"})).status,204);
  assert.equal((await history(b,a)).at(-1).removed,true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM moderation_log WHERE actor_id=? AND action='remove-chat-report'").get(staff.id).n,1);
  assert.deepEqual((await call(staff,queue)).data,[]);
  assert.equal(stored().sealed,null);
});

test("anexo protegido exige o par autorizado, respeita bloqueio, ocultação, exclusão e cota", async () => {
  const d=await register("dan_chat"),e=await register("emi_chat");
  const publicKey="-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nQQ==\n-----END PGP PUBLIC KEY BLOCK-----";
  for (const u of [d,e]) assert.equal((await call(u,"/me/chat-key","PUT",{publicKey})).status,204);
  // Shape-only fixtures. The browser crypto tests exercise real signatures and wrong keys.
  const armor=value=>"-----BEGIN PGP MESSAGE-----\n\n"+value+"\n-----END PGP MESSAGE-----";
  const route="/messages/"+e.id+"/sealed";
  const envelope={nonce:key(),ciphertext:armor("AQ=="),attachment:armor("Qg==")+"\n"};
  const submit=body=>call(d,route,"POST",body);
  for (const bad of ["conteúdo aberto",{},armor("A".repeat(384*1024))])
    assert.equal((await submit({...envelope,attachment:bad})).status,400);
  const sent=await submit(envelope);
  assert.equal(sent.status,201);
  const {id}=sent.data;
  const read=(person,peer)=>call(person,"/messages/"+peer.id+"/sealed/"+id+"/attachment");
  const check=(person,peer)=>call(person,"/messages/"+peer.id+"/keys?messageId="+id);
  const grant=await check(e,d);
  assert.equal(grant.data.nonce,envelope.nonce);
  assert.equal(grant.data.ciphertext,undefined);
  assert.match(grant.headers.get("cache-control"),/no-store/);
  assert.equal((await check(c,d)).status,404);
  assert.equal((await submit(envelope)).data.id,id);
  assert.equal((await submit({...envelope,attachment:armor("Qw==")})).status,409);
  assert.equal((await call(d,"/messages/"+d.id+"/sealed","POST",envelope)).status,409);
  const row=(await history(e,d)).at(-1);
  assert.deepEqual(row.sealed,{nonce:envelope.nonce,ciphertext:envelope.ciphertext});
  assert(!JSON.stringify(row).includes("Qg=="));
  assert.equal((await read(null,d)).status,401);
  assert.equal((await read(c,d)).status,404);
  assert.equal((await read(d,d)).status,404);
  assert.equal((await read(d,e)).data.armored,envelope.attachment);
  const received=await read(e,d);
  assert.equal(received.data.armored,envelope.attachment);
  assert.match(received.headers.get("cache-control"),/no-store/);
  await call(e,"/messages/blocks/"+d.id,"PUT");
  assert.equal((await read(e,d)).status,404);
  assert.equal((await read(d,e)).status,404);
  assert.equal((await check(e,d)).status,403);
  await call(e,"/messages/blocks/"+d.id,"DELETE");
  assert.equal((await read(e,d)).status,200);
  assert.equal((await update(e,id,"hide",true)).status,200);
  assert.equal((await read(e,d)).status,404);
  assert.equal((await read(d,e)).status,200);
  assert.equal((await check(e,d)).status,404);
  assert.equal((await check(d,e)).status,200);
  const full={...envelope,attachment:armor("A".repeat(380*1024))};
  for (let i=0;i<21;i++) assert.equal((await submit({...full,nonce:key()})).status,201);
  const refused=await submit({...full,nonce:key()});
  assert.equal(refused.status,400);
  assert.match(refused.data.error,/Cota/);
  assert.equal((await history(e,d)).length,22);
  assert.equal((await update(d,id,"delete")).status,200);
  assert.equal((await read(d,e)).status,404);
  assert.equal(db.prepare("SELECT 1 FROM chat_sealed_files WHERE message_id=?").get(id),undefined);
});

test("encaminhar texto e documento próprio revalida origem, alvo e repetição",async()=>{
  const [author,reader,target]=await Promise.all(["autor_doc","leitor_doc","destino_doc"].map(register));
  const form=new FormData();
  form.set("file",new Blob(["texto de ensaio"],{type:"text/plain"}),"nota.txt");
  form.set("to",reader.id);
  form.set("text","Minha nota");
  const sent=await call(author,"/messages/upload","POST",form,{"X-Upload-Key":key()});
  assert.equal(sent.status,201);
  const id=sent.data.id;
  const forward=(from,include=true,k=key(),extra={})=>call(from,"/messages","POST",{
    to:target.id,forwardId:id,forwardFile:include,text:"Minha nota",...extra,
  },{"X-Message-Key":k});
  assert.equal((await forward(target,false)).status,409);
  assert.equal((await forward(reader)).status,409);
  const plain=await forward(reader,false);
  assert.equal(plain.status,201);
  assert.equal(plain.data.attachment,undefined);
  const token=key();
  const copy=await forward(author,true,token);
  assert.equal(copy.status,201);
  assert.equal(copy.data.attachment.name,"nota.txt");
  assert.equal((await forward(author,true,token)).data.id,copy.data.id);
  assert.equal((await history(target,author)).length,1);
  assert.equal((await call(target,copy.data.attachment.downloadUrl.replace(/^\/api/,""))).data.toString(),"texto de ensaio");
  assert.equal((await forward(author,false,key(),{text:"Alterado"})).status,409);
  await update(reader,id,"hide",true);
  assert.equal((await forward(reader,false)).status,409);
  const ephemeral=await send(author,reader,"Minha nota",{ttl:60});
  assert.equal((await forward(author,false,key(),{forwardId:ephemeral.data.id})).status,409);
  const onceOnly=await once("image/png");
  assert.equal((await send(a,target,"Legenda",{forwardId:onceOnly.data.id})).status,409);
  await call(target,"/messages/blocks/"+author.id,"PUT");
  assert.equal((await forward(author)).status,403);
  await call(target,"/messages/blocks/"+author.id,"DELETE");
  await update(author,id,"delete",true);
  assert.equal((await forward(author)).status,409);
});

test("GIF animado mantém os quadros apenas para os participantes autorizados",async()=>{
  const {default:sharp}=await import("sharp");
  const frames=Buffer.concat([Buffer.alloc(16*16*3,45),Buffer.alloc(16*16*3,200)]);
  const gif=await sharp(frames,{raw:{width:16,height:32,channels:3,pageHeight:16}})
    .gif({delay:[120,180]}).toBuffer();
  const from=await register("gifenvio"),to=await register("gifdestino");
  const form=new FormData();
  form.set("to",to.id);
  form.set("file",new Blob([gif],{type:"image/gif"}),"gif.gif");
  const sent=await call(from,"/messages/upload","POST",form,{"X-Upload-Key":key()});
  assert.equal(sent.status,201);
  const path=sent.data.attachment.previewUrl.replace(/^\/api/,"");
  assert.equal((await call(c,path)).status,404);
  const preview=await call(to,path);
  assert.equal(preview.status,200);
  assert.equal((await sharp(preview.data,{animated:true}).metadata()).pages,2);
  await update(from,sent.data.id,"delete",true);
  assert.equal((await call(to,path)).status,404);
});

test("a validade protegida é fixa, inclui o anexo e não permite reenvio após expirar",async()=>{
  const sender=await register("timer_writer"),reader=await register("timer_reader");
  const publicKey="-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nQQ==\n-----END PGP PUBLIC KEY BLOCK-----";
  for (const account of [sender,reader])
    assert.equal((await call(account,"/me/chat-key","PUT",{publicKey})).status,204);
  const route="/messages/"+reader.id;
  assert.equal((await call(sender,route+"/keys")).data.supportsExpiry,true);
  const armor="-----BEGIN PGP MESSAGE-----\n\nQQ==\n-----END PGP MESSAGE-----";
  const expiresAt=new Date(Date.now()+60000).toISOString();
  const data={ciphertext:armor,attachment:armor,nonce:key(),expiresAt};
  const submit=value=>call(sender,route+"/sealed","POST",value);
  for (const invalid of [true,123,"",new Date(0).toISOString(),new Date(Date.now()+90000000).toISOString()])
    assert.equal((await submit({...data,expiresAt:invalid})).status,400);
  const result=await submit(data);
  assert.equal(result.status,201);
  const {id}=result.data;
  assert.equal((await submit(data)).data.id,id);
  assert.equal((await submit({...data,expiresAt:null})).status,409);
  assert.equal((await submit({...data,expiresAt:new Date(Date.now()+3600000).toISOString()})).status,409);
  const [received]=await history(reader,sender);
  assert.equal(received.expires_at,expiresAt);
  const read=()=>call(reader,"/messages/"+sender.id+"/sealed/"+id+"/attachment");
  assert.equal((await read()).status,200);
  db.prepare("UPDATE messages SET expires_at=? WHERE id=?").run(new Date(0).toISOString(),id);
  assert.equal((await read()).status,404);
  assert.equal((await call(reader,"/messages/"+sender.id+"/keys?messageId="+id)).status,404);
  assert.equal((await submit(data)).status,409);
  for (const [viewer,peer] of [[reader,sender],[sender,reader]]) {
    const [removed]=await history(viewer,peer);
    assert.ok(removed.removed);
    assert.equal(removed.sealed,undefined);
  }
});
