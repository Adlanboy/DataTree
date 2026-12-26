import { WebSocketServer } from 'ws';

// One initial credential frame. No tokens in paths, logs or subprotocols.
export function attachSockets(server,{accounts,getUser,restriction,liveEvents}) {
  const ws = new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
  server.on('upgrade',(req,socket,head)=>{
    if (req.url!=='/api/live'||ws.clients.size>=1000) return socket.destroy();
    ws.handleUpgrade(req,socket,head,peer=>{
      const timeout=setTimeout(()=>peer.terminate(),5000);
      peer.on('error',()=>peer.terminate());
      peer.once('close',()=>clearTimeout(timeout));
      peer.once('message',(frame,binary)=>{
        clearTimeout(timeout);
        try {
          if (binary) return peer.terminate();
          const {claims}=accounts.check(frame.toString(),String(req.headers['user-agent']||'').slice(0,160));
          peer.on('message',()=>peer.terminate());
          liveEvents.subscribe(claims.id,peer,()=>{
            const account=getUser(claims.id);
            return account && !restriction(account) && accounts.valid(claims);
          });
        } catch { peer.terminate(); }
      });
    });
  });
  server.on('close',()=>ws.close());
}
