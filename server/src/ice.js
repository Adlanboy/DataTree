import {createHmac,randomUUID} from 'node:crypto';

// TURN REST API credentials are scoped to a short validity window.
// The server's shared secret is never sent to a browser.
export function iceServers(accepted=true,env=process.env) {
  const servers=[];
  const stun=env.DATATREE_STUN_URL;
  if(stun && /^stuns?:[a-z0-9.-]+(:[0-9]+)?$/i.test(stun)) servers.push({urls:stun});
  const urls=env.DATATREE_TURN_URL;
  const key=env.DATATREE_TURN_SECRET;
  if(accepted && urls && key && Buffer.byteLength(key)>=32 &&
    /^turns?:[a-z0-9.-]+(:[0-9]+)?(\?transport=(udp|tcp))?$/i.test(urls)) {
    const username=String(Math.floor(Date.now()/1000)+3900)+":"+randomUUID();
    servers.push({urls,username,credential:createHmac("sha1",key).update(username).digest("base64")});
  }
  return servers;
}
