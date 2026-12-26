import {iceServers} from "./ice.js";
// The signalling server only keeps invitations and short-lived SDP in memory.
// Media goes directly between participants via WebRTC, after both consent.
export function installCalls(app, { db, auth, getUser, canSendMessage, liveEvents, invalid, id }) {
  const calls = new Map();
  const recent = new Map();
  const existing = db.prepare(`SELECT 1 FROM messages WHERE deleted_at IS NULL AND
    ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)) LIMIT 1`);
  const signal = (person) => liveEvents.signal(person,"messages");
  function remove(call) {
    for (const user of [call.from,call.to]) calls.delete(user);
    signal(call.from);
    signal(call.to);
  }
  function permitted(from,to) {
    const a = getUser(from), b = getUser(to);
    return !!(a && b && a.id !== b.id && canSendMessage(a.id,b) && canSendMessage(b.id,a));
  }
  const sweep = setInterval(() => {
    if (!db.open) return clearInterval(sweep);
    for (const call of new Set(calls.values())) if (call.expires <= Date.now()) remove(call);
    for (const [user,time] of recent) if (time <= Date.now()) recent.delete(user);
  }, 10000);
  sweep.unref();
  function current(user) {
    const call = calls.get(user);
    if (!call) return;
    if (call.expires <= Date.now() || !permitted(call.from,call.to)) {
      remove(call);
      return;
    }
    return call;
  }
  function present(call,me) {
    const incoming = call.to === me;
    const peer = getUser(incoming ? call.from : call.to);
    return {
      id:call.id, kind:call.kind, accepted:call.accepted, incoming,
      iceServers:call.accepted ? (incoming ? call.calleeIce : call.callerIce) : iceServers(false),
      peer:{id:peer.id,username:peer.username,name:peer.name},
      description:incoming ? call.offer : call.answer,
    };
  }
  const privateRoute = (_req,res,next) => { res.set("Cache-Control","private, no-store"); next(); };
  app.get("/api/calls",auth,privateRoute,(req,res) => {
    const call = current(req.user.id);
    res.json(call ? present(call,req.user.id) : null);
  });
  app.post("/api/calls",auth,privateRoute,(req,res) => {
    const { to,kind } = req.body ?? {};
    const from = req.user.id;
    if (!["audio","video"].includes(kind) || typeof to !== "string") throw invalid("Chamada inválida.");
    if (!permitted(from,to) || !existing.get(from,to,to,from)) {
      return res.status(403).json({error:"Inicie uma conversa antes de ligar."});
    }
    if (current(from) || current(to)) return res.status(409).json({error:"Chamada indisponível."});
    if (recent.get(from)>Date.now()) return res.status(429).json({error:"Aguarde para ligar novamente."});
    const call = { id:id(), from,to,kind, accepted:false, expires:Date.now()+60000 };
    calls.set(from,call);
    calls.set(to,call);
    recent.set(from,Date.now()+15000);
    signal(to);
    res.status(201).json(present(call,from));
  });
  app.post("/api/calls/:id/:action",auth,privateRoute,(req,res) => {
    const me = req.user.id, call = current(me);
    if (!call || call.id !== req.params.id) return res.status(404).json({error:"Chamada encerrada."});
    const { action } = req.params;
    const incoming = call.to === me;
    if (action === "end") {
      remove(call);
      return res.sendStatus(204);
    }
    if (action === "accept" && incoming && !call.accepted) {
      // Polls must not keep minting new identities or extending the TURN lease.
      call.calleeIce = iceServers();
      call.callerIce = iceServers();
      call.accepted = true;
    } else if (call.accepted && ((action === "offer" && !incoming && !call.offer)
        || (action === "answer" && incoming && call.offer && !call.answer))) {
      const sdp = req.body?.sdp;
      if (typeof sdp !== "string" || !sdp.startsWith("v=0") || sdp.length > 64000 || sdp.includes("m=application"))
        throw invalid("Descrição de mídia inválida.");
      call[action] = { type:action, sdp };
    } else return res.status(409).json({error:"Etapa de chamada indisponível."});
    call.expires = Date.now() + (call.answer ? 3600000 : 60000);
    signal(incoming ? call.from : call.to);
    res.json(present(call,me));
  });
}
