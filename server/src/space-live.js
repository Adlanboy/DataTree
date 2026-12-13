import { randomUUID } from "node:crypto";

// Signalling and chat exist only during the live room. Never persist SDP/IP data.
export function installSpaceLive(app, { db, scoped, locate, members, owners, contact, membership, people, notice, text, invalid }) {
  const rooms = new Map();
  const ttl = 20000;
  const path = scoped + "/broadcast";
  const missing = (res) => res.status(404).json({ error: "Transmissão indisponível." });
  const conflict = (res) => res.status(409).json({ error: "Transmissão ocupada ou com lotação máxima." });
  const iceServers = [];
  const stun = process.env.DATATREE_STUN_URL;
  if (stun && /^stuns?:[a-z0-9.-]+(:[0-9]+)?$/i.test(stun)) iceServers.push({ urls: stun });
  const sweep = setInterval(() => {
    if (!db.open) { clearInterval(sweep); rooms.clear(); return; }
    for (const [id, room] of rooms) if (room.expires <= Date.now()) rooms.delete(id);
  }, ttl);
  sweep.unref();
  function find(group) {
    const room = rooms.get(group.id);
    if (!room) return null;
    if (room.owner !== group.owner.id || room.expires <= Date.now()) {
      rooms.delete(group.id);
      return null;
    }
    for (const [id, peer] of room.peers) {
      if (peer.expires <= Date.now() || membership.get(group.id, id)?.state !== "member" || !contact(room.owner, id))
        room.peers.delete(id);
    }
    return room;
  }
  function sdp(value) {
    if (typeof value !== "string" || !value.startsWith("v=0") || value.length > 32000 ||
        !/^m=video /m.test(value) || /^m=(?!video |audio )/m.test(value) || value.split(/^m=/m).length > 3)
      throw invalid("Descrição de mídia inválida.");
    return value;
  }
  app.post(path, locate, owners, (req, res) => {
    const group = req.space;
    if (req.body?.consent !== true) throw invalid("Confirme o uso da conexão direta.");
    if (find(group) || rooms.size >= 100) return conflict(res);
    const room = { id: randomUUID(), owner: req.user.id, lease: randomUUID(), expires: Date.now() + ttl, peers: new Map(), chat: [] };
    for (const { user_id } of people.all(group.id)) notice(req.user.id, user_id, group, "iniciou uma transmissão no espaço.");
    rooms.set(group.id, room);
    res.status(201).json({ id: room.id, lease: room.lease, iceServers });
  });
  app.post(path + "/:id/join", locate, members, (req, res) => {
    const room = find(req.space);
    if (!room || room.id !== req.params.id || req.space.mine) return missing(res);
    if (req.body?.consent !== true) throw invalid("Confirme o uso da conexão direta.");
    if (room.peers.has(req.user.id) || room.peers.size >= 4) return conflict(res);
    const peer = { id: randomUUID(), lease: randomUUID(), expires: Date.now() + ttl };
    room.peers.set(req.user.id, peer);
    res.status(201).json({ id: room.id, lease: peer.lease, iceServers });
  });
  app.post(path + "/:id/sync", locate, members, (req, res) => {
    const room = find(req.space);
    if (!room || room.id !== req.params.id) return missing(res);
    const me = req.user.id;
    const session = req.space.mine ? room : room.peers.get(me);
    const body = req.body || {};
    if (!session || session.lease !== body.lease) return missing(res);
    if (body.leave === true) {
      if (req.space.mine) rooms.delete(req.space.id);
      else room.peers.delete(me);
      return res.status(204).end();
    }
    if (body.offer !== undefined) {
      if (req.space.mine || session.offer) return conflict(res);
      session.offer = sdp(body.offer);
    }
    if (body.answer !== undefined) {
      if (!req.space.mine) return missing(res);
      const viewer = [...room.peers.values()].find((peer) => peer.id === body.peer);
      if (viewer?.offer && !viewer.answer) viewer.answer = sdp(body.answer);
    }
    if (body.chat !== undefined) {
      const message = text(body.chat, "Comentário", 500, { required: true });
      room.chat.push({ from: me, text: message, id: randomUUID() });
      if (room.chat.length > 50) room.chat.shift();
    }
    session.expires = Date.now() + ttl;
    const chat = [];
    for (const line of room.chat) {
      const sender = contact(me, line.from);
      if (sender && membership.get(req.space.id, sender.id)?.state === "member")
        chat.push({ id: line.id, text: line.text, username: sender.username });
    }
    const peers = req.space.mine ? Array.from(room.peers.values(), (peer) =>
      ({ id: peer.id, offer: peer.answer ? null : peer.offer })) : undefined;
    res.json({ chat, peers, answer: req.space.mine ? undefined : session.answer, viewers: room.peers.size });
  });
  return (group) => group.member ? find(group)?.id : undefined;
}
