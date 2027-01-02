import { createHmac } from "node:crypto";
import { vault } from "./security/vault.js";

const lifetime = 86400;
const capacity = 5000;

export function createPresence({ url = process.env.REDIS_URL, secret = process.env.REDIS_PRESENCE_SECRET } = {}) {
  const recent = new Map();
  let client, connecting, retryAt = 0;
  if (url) {
    let target;
    try { target = new URL(url); } catch { throw new Error("REDIS_URL inválida."); }
    if (target.protocol !== "rediss:" &&
        !(target.protocol === "redis:" && ["localhost","127.0.0.1","[::1]"].includes(target.hostname)))
      throw new Error("Use rediss:// fora do servidor local.");
    if (!secret || Buffer.byteLength(secret) < 32) throw new Error("Defina REDIS_PRESENCE_SECRET com pelo menos 32 bytes.");
  }
  const fields = url && vault(secret);
  const key = id => "datatree:presence:" + createHmac("sha256",secret).update(id).digest("hex");

  function unavailable() {
    if (Date.now() >= retryAt) console.warn(JSON.stringify({ event:"presence_cache_unavailable" }));
    retryAt = Date.now()+30000;
  }

  async function connection() {
    if (!url || Date.now() < retryAt) return null;
    if (client?.isReady) return client;
    if (!connecting) connecting = (async () => {
      const { createClient } = await import("redis");
      client = createClient({ url, disableOfflineQueue:true, commandsQueueMaxLength:128,
        socket:{ reconnectStrategy:false, connectTimeout:500 }, commandOptions:{ timeout:300 } });
      client.on("error",unavailable);
      await client.connect();
      return client;
    })().catch(() => { unavailable(); return null; }).finally(() => { connecting = null; });
    return connecting;
  }

  async function run(command) {
    const active = await connection();
    if (!active) return;
    try { return await command(active); }
    catch { unavailable(); }
  }

  function local(id) {
    const value = recent.get(id);
    if (value && Date.now()-value.at < lifetime*1000) return value;
    recent.delete(id);
  }

  return {
    local,
    async get(id) {
      const raw = url && await run(active => active.get(key(id)));
      let value;
      try {
        if (raw) value = JSON.parse(fields.open(raw,key(id)));
      } catch { /* Ignore unreadable or tampered cache records. */ }
      const own = local(id);
      if (!value || !Number.isSafeInteger(value.at) || Date.now()-value.at >= lifetime*1000 ||
          value.at > Date.now()+5000 || (own && own.at >= value.at)) return own;
      return value;
    },
    async set(id,state) {
      recent.delete(id);
      if (recent.size >= capacity) recent.delete(recent.keys().next().value);
      recent.set(id,state);
      if (url) await run(active => active.set(key(id),fields.seal(JSON.stringify(state),key(id)),{ EX:lifetime }));
    },
    async delete(id) {
      recent.delete(id);
      if (url) await run(active => active.del(key(id)));
    },
    close() {
      if (client?.isOpen) client.destroy();
      recent.clear();
    },
  };
}
