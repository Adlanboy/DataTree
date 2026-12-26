import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createPresence } from "../src/presence.js";

test("presença local expira em 24h, pode ser removida e requer TLS fora do loopback",async () => {
  const local = createPresence({url:""});
  assert.throws(() => createPresence({url:"redis://cache.example.test"}),/rediss/);
  assert.throws(() => createPresence({url:"rediss://cache.example.test",secret:"short"}),/32 bytes/);
  await local.set("me",{ at:Date.now()-86400001 });
  assert.equal(await local.get("me"), undefined);
  await local.set("me",{ mode:"idle",at:Date.now() });
  assert.equal((await local.get("me")).mode,"idle");
  await local.delete("me");
  assert.equal(await local.get("me"), undefined);
  local.close();
});

if (process.env.DATATREE_TEST_REDIS_PORT) {
  test("Redis compartilha a presença cifrada, respeita TTL, separa instâncias e revoga o dado", async t => {
    const url = "redis://127.0.0.1:"+Number(process.env.DATATREE_TEST_REDIS_PORT);
    const secret = randomBytes(32).toString("hex");
    const { createClient } = await import("redis");
    const inspector = createClient({url,socket:{reconnectStrategy:false}});
    const writer = createPresence({url,secret}), reader = createPresence({url,secret});
    const other = createPresence({url,secret:randomBytes(32).toString("hex")});
    t.after(()=>{ writer.close(); reader.close(); other.close(); if(inspector.isOpen) inspector.destroy(); });
    await inspector.connect();
    const data = { mode:"typing",to:"local-recipient",at:Date.now(),epoch:2,recipientEpoch:4 };
    const user = "test-"+randomBytes(16).toString("hex");
    await writer.set(user,data);
    assert.deepEqual(await reader.get(user),data);
    assert.equal(await other.get(user),undefined);
    const { createHmac } = await import("node:crypto");
    const key = "datatree:presence:"+createHmac("sha256",secret).update(user).digest("hex");
    assert.doesNotMatch(await inspector.get(key),/local-recipient|typing/);
    const ttl = await inspector.ttl(key);
    assert.ok(ttl>86300 && ttl<=86400);
    await writer.delete(user);
    assert.equal(await reader.get(user),undefined);
  });
}
