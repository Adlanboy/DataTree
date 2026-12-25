import test from "node:test";
import assert from "node:assert/strict";
import { generate, unlock, fingerprint, seal, unseal, openProtectedFile, readProtectedMessage } from "../chat-keys.js";

test("OpenPGP protege texto, exige assinaturas, vínculo com a conversa e chaves conferidas",async () => {
  const pass=crypto.randomUUID();
  const secretA=await generate("a",pass),secretB=await generate("b",pass);
  await assert.rejects(unlock(secretA,"errada"));
  const a=await unlock(secretA,pass), b=await unlock(secretB,pass);
  const pubA=a.toPublic().armor(), pubB=b.toPublic().armor();
  const pinA=await fingerprint(pubA),pinB=await fingerprint(pubB);
  const body={sender:"a",recipient:"b",nonce:"00000000000000000000000000000000",text:"Mensagem privada 🌿"};
  await assert.rejects(seal(a,pubB,pinB,{...body,nonce:"bad"}),/Dados da mensagem protegida inválidos/);
  await assert.rejects(seal(a,pubB,pinB,{...body,text:"x".repeat(5001)}),/Dados da mensagem protegida inválidos/);
  await assert.rejects(seal(a,pubB,pinB,{...body,recipient:""}),/Dados da mensagem protegida inválidos/);
  await assert.rejects(seal(a,pubB,pinB,{...body,expiresAt:"invalid"}),/Prazo inválido ou expirado/);
  await assert.rejects(seal(a,pubB,pinB,{...body,expiresAt:new Date(Date.now()+86401000).toISOString()}),/Prazo inválido ou expirado/);
  const sealed=await seal(a,pubB,pinB,body);
  assert.ok(!JSON.stringify(sealed).includes(body.text));
  const row={sender_id:"a",receiver_id:"b",sealed};
  assert.equal(await unseal(b,pubA,pinA,row,"b"),body.text);
  assert.equal(await unseal(a,pubB,pinB,row,"a"),body.text);
  await assert.rejects(unseal(b,pubA,pinB,row,"b"));
  await assert.rejects(unseal(b,pubB,pinB,row,"b"));
  await assert.rejects(unseal(b,pubA,pinA,{...row,receiver_id:"c"},"b"));
  await assert.rejects(unseal(b,pubA,pinA,{...row,sender_id:"c"},"b"));
  await assert.rejects(unseal(b,pubA,pinA,{...row,sealed:{...sealed,nonce:"ffffffffffffffffffffffffffffffff"}},"b"));
  await assert.rejects(seal(a,pubB,pinA,body));
  const expiresAt=new Date(Date.now()+60000).toISOString();
  const timed={...row,expires_at:expiresAt,sealed:await seal(a,pubB,pinB,{...body,expiresAt})};
  assert.equal(timed.sealed.expiresAt,expiresAt);
  assert.equal(await unseal(b,pubA,pinA,timed,"b"),body.text);
  await assert.rejects(unseal(b,pubA,pinA,{...timed,expires_at:null},"b"),/prazo/);
  await assert.rejects(unseal(b,pubA,pinA,{...timed,expires_at:new Date(Date.now()+3600000).toISOString()},"b"),/prazo/);
  const past=new Date(Date.now()-1000).toISOString();
  const old={...row,expires_at:past,sealed:await seal(a,pubB,pinB,{...body,expiresAt:past})};
  await assert.rejects(unseal(b,pubA,pinA,old,"b"),/prazo/);
});

test("anexo OpenPGP assinado exige integridade, par e nonce sem divulgar nome ou conteúdo",async()=>{
  const phrase=crypto.randomUUID();
  const create=async id=>unlock(await generate(id,phrase),phrase);
  const [a,b]=await Promise.all([create("a"),create("b")]);
  const pubA=a.toPublic().armor(),pubB=b.toPublic().armor();
  const pinA=await fingerprint(pubA),pinB=await fingerprint(pubB);
  const body={sender:"a",recipient:"b",text:"Texto protegido",nonce:"11111111111111111111111111111111"};
  const content="Resumo do mês 🌿";
  const file=new File([content],"Relatório 01.txt");
  const {attachment,...sealed}=await seal(a,pubB,pinB,body,file);
  const row={sender_id:"a",receiver_id:"b",sealed};
  const receive=(armored,message=row)=>openProtectedFile(b,pubA,pinA,message,"b",armored);
  for(const value of [content,file.name,body.text]) assert.ok(!JSON.stringify({attachment,sealed}).includes(value));
  const read=await readProtectedMessage(b,pubA,pinA,row,"b");
  assert.equal(read.file.name,file.name);
  assert.equal(read.text,body.text);
  const {data}=await receive(attachment);
  assert.equal(new TextDecoder().decode(data),content);
  assert.equal((await openProtectedFile(a,pubB,pinB,row,"a",attachment)).name,file.name);
  const another=await seal(a,pubB,pinB,{...body,nonce:"22222222222222222222222222222222"},file);
  await assert.rejects(receive(another.attachment));
  await assert.rejects(receive(attachment,{...row,sealed:{...sealed,nonce:"tampered"}}));
  await assert.rejects(receive(attachment.slice(1)));
  await assert.rejects(openProtectedFile(b,pubA,pinB,row,"b",attachment));
  const {tone}=await import("../../e2e/tone.js");
  const wav=tone();
  const audio=await seal(a,pubB,pinB,body,new File([wav],"voz.wav"));
  assert.ok(!JSON.stringify(audio).includes("voz.wav"));
  const opened=await receive(audio.attachment,{...row,sealed:audio});
  assert.deepEqual(Buffer.from(opened.data),wav);
  for(const offset of [0,4,8,16,20,22,24,28,32,34,36,40]) {
    const bad=Buffer.from(wav);
    bad[offset]^=255;
    await assert.rejects(seal(a,pubB,pinB,body,new File([bad],"voz.wav")));
  }
  await assert.rejects(seal(a,pubB,pinB,body,new File([wav,"EXTRA"],"voz.wav")));
  const maximum=await seal(a,pubB,pinB,body,new File(["x".repeat(256*1024)],"máximo.txt"));
  assert(maximum.attachment.length<=384*1024);
  assert.equal((await receive(maximum.attachment,{...row,sealed:maximum})).data.length,256*1024);
  for(const bad of [new File(["x"],"other.exe"),new File(["x"],"../x.txt"),new File(["x"],"fake.jpg"),
    new File(["\0"],"bad.txt"),new File(["x".repeat(256*1024+1)],"too-large.txt")])
    await assert.rejects(seal(a,pubB,pinB,body,bad));
});

test("fotos protegidas rejeitam dimensões excessivas, cabeçalhos incompletos e animação antes da decodificação",async()=>{
  const {cleanProtectedImage,ProtectedImageError}=await import("../protected-image.js");
  const png=Buffer.alloc(45);
  png.writeUInt32BE(13,8);
  png.write("IHDR",12);
  png.writeUInt32BE(2000,16);
  png.writeUInt32BE(2001,20);
  png.write("IDAT",37);
  await assert.rejects(cleanProtectedImage(png,true,256*1024),ProtectedImageError);
  png.writeUInt32BE(1,20);
  png.write("acTL",37);
  await assert.rejects(cleanProtectedImage(png,true,256*1024),ProtectedImageError);
  for (const hex of ["ffd8ff","ffd8ffe10009","ffd8ffc0000808ffff100003","ffd8ffd9"])
    await assert.rejects(cleanProtectedImage(Buffer.from(hex,"hex"),false,256*1024),ProtectedImageError);
});
