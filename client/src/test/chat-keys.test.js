import test from "node:test";
import assert from "node:assert/strict";
import { generate, unlock, fingerprint, seal, unseal } from "../chat-keys.js";

test("OpenPGP protege texto, exige assinaturas, vínculo com a conversa e chaves conferidas",async () => {
  const pass=crypto.randomUUID();
  const secretA=await generate("a",pass),secretB=await generate("b",pass);
  await assert.rejects(unlock(secretA,"errada"));
  const a=await unlock(secretA,pass), b=await unlock(secretB,pass);
  const pubA=a.toPublic().armor(), pubB=b.toPublic().armor();
  const pinA=await fingerprint(pubA),pinB=await fingerprint(pubB);
  const body={sender:"a",recipient:"b",nonce:"nonce",text:"Mensagem privada 🌿"};
  const sealed=await seal(a,pubB,pinB,body);
  assert.ok(!JSON.stringify(sealed).includes(body.text));
  const row={sender_id:"a",receiver_id:"b",sealed};
  assert.equal(await unseal(b,pubA,pinA,row,"b"),body.text);
  assert.equal(await unseal(a,pubB,pinB,row,"a"),body.text);
  await assert.rejects(unseal(b,pubA,pinB,row,"b"));
  await assert.rejects(unseal(b,pubB,pinB,row,"b"));
  await assert.rejects(unseal(b,pubA,pinA,{...row,receiver_id:"c"},"b"));
  await assert.rejects(seal(a,pubB,pinA,body));
});
