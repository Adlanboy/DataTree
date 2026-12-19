import { minorStatus } from "./security/minors.js";
import { createPresence } from "./presence.js";

export function migrateMessageBlocks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS message_blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    CHECK(blocker_id<>blocked_id),
    PRIMARY KEY(blocker_id,blocked_id)
  );
  CREATE INDEX IF NOT EXISTS idx_message_blocks_other ON message_blocks(blocked_id);`);
}

const policies = new Set(["everyone", "following", "none", "requests"]);

export function installMessagePrivacy(app, { db, auth, getUser, restriction, invalid, now, onChange }) {
  if (!db.prepare("PRAGMA table_info(users)").all().some((column) => column.name === "message_policy")) {
    db.exec(`ALTER TABLE users ADD COLUMN message_policy TEXT NOT NULL DEFAULT 'everyone'
      CHECK(message_policy IN ('everyone','following','none'))`);
  }
  migrateMessageBlocks(db);
  db.exec(`CREATE TABLE IF NOT EXISTS chat_requests (
    sender_id TEXT REFERENCES users(id) ON DELETE CASCADE, receiver_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK(state IN ('pending','accepted','denied')), created_at TEXT NOT NULL,
    PRIMARY KEY(sender_id,receiver_id)
  );
  CREATE INDEX IF NOT EXISTS idx_chat_requests_owner ON chat_requests(receiver_id,state,created_at)`);
  const requestState = db.prepare("SELECT state FROM chat_requests WHERE sender_id=? AND receiver_id=?");
  const columns = db.prepare("PRAGMA table_info(users)").all().map((column) => column.name);
  if (!columns.includes("chat_requests_only")) db.exec("ALTER TABLE users ADD COLUMN chat_requests_only INTEGER NOT NULL DEFAULT 0");
  if (!columns.includes("show_receipts")) db.exec("ALTER TABLE users ADD COLUMN show_receipts INTEGER NOT NULL DEFAULT 1");
  if (!columns.includes("show_activity")) db.exec("ALTER TABLE users ADD COLUMN show_activity INTEGER NOT NULL DEFAULT 0");
  if (!columns.includes("activity_epoch")) db.exec("ALTER TABLE users ADD COLUMN activity_epoch INTEGER NOT NULL DEFAULT 0");
  db.exec(`CREATE TRIGGER IF NOT EXISTS clear_activity_on_block AFTER INSERT ON message_blocks
    BEGIN UPDATE users SET activity_epoch=activity_epoch+1 WHERE id IN (NEW.blocker_id,NEW.blocked_id); END`);
  const activity = createPresence();
  const hasChat = db.prepare(`SELECT 1 FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`);
  const cleanup = setInterval(() => {
    if (!db.open) { clearInterval(cleanup); activity.close(); }
  }, 60000);
  cleanup.unref();
  const blocked = db.prepare("SELECT 1 FROM message_blocks WHERE blocker_id=? AND blocked_id=?");
  const follows = db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?");
  const protectedResponse = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

  const minor=minorStatus(db);
  const approved=db.prepare("SELECT 1 FROM profile_access WHERE user_id=? AND viewer_id=?");
  function canSend(senderId, target) {
    if (senderId === target.id) return !restriction(target);
    if (blocked.get(senderId, target.id) || blocked.get(target.id, senderId) || restriction(target)) return false;
    if (target.message_policy === "none") return false;
    const youngSender=minor(senderId), youngRecipient=minor(target.id);
    if (youngSender || youngRecipient) {
      // An old public follow is not approval to contact a protected account.
      return !!follows.get(senderId,target.id) && !!follows.get(target.id,senderId)
        && (!youngSender || !!approved.get(senderId,target.id))
        && (!youngRecipient || !!approved.get(target.id,senderId));
    }
    if (target.chat_requests_only && !follows.get(target.id,senderId))
      return requestState.get(senderId,target.id)?.state==="accepted";
    return target.message_policy !== "following" || !!follows.get(target.id, senderId);
  }
  function permissions(senderId, target) {
    const result = { canSend: canSend(senderId, target), blockedByMe: !!blocked.get(senderId, target.id) };
    if (!result.canSend && target.chat_requests_only && !minor(senderId) && !minor(target.id) && !result.blockedByMe && !restriction(target)
        && !blocked.get(target.id,senderId)) {
      result.request = requestState.get(senderId,target.id) ? "pending" : "available";
    }
    return result;
  }
  function profile(owner) {
    const blockedAccounts = db.prepare(`SELECT u.id,u.name,u.username FROM message_blocks b
      JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC,u.username`).all(owner.id);
    return { ...(minor(owner.id) ? {restrictedContacts:true} : {}), policy: owner.chat_requests_only ? "requests" : owner.message_policy, blocked: blockedAccounts, receipts: !!owner.show_receipts, activity: !!owner.show_activity };
  }

  app.get("/api/me/message-privacy", auth, protectedResponse, (req, res) => res.json(profile(req.account)));
  app.patch("/api/me/message-privacy", auth, protectedResponse, async (req, res) => {
    const policy = req.body?.policy;
    if (!policies.has(policy)) throw invalid("Escolha quem pode mandar mensagens.");
    const { receipts=!!req.account.show_receipts, activity:show=!!req.account.show_activity } = req.body;
    if (typeof receipts !== "boolean" || typeof show !== "boolean") throw invalid("Escolha de privacidade inválida.");
    if (minor(req.user.id) && (show || receipts || !["none","following"].includes(policy)))
      throw invalid("A proteção para menores permite apenas amigos mútuos ou ninguém, sem presença e confirmações de leitura.");
    db.prepare("UPDATE users SET message_policy=?,show_receipts=?,show_activity=?,chat_requests_only=?,activity_epoch=activity_epoch+1 WHERE id=?")
      .run(policy==="requests" ? "following" : policy, Number(receipts), Number(show), Number(policy==="requests"), req.user.id);
    await activity.delete(req.user.id);
    onChange(req.user.id);
    res.json(profile(getUser(req.user.id)));
  });
  app.put("/api/messages/requests/:id",auth,protectedResponse,(req,res) => {
    const me=req.user.id, target=getUser(req.params.id);
    if (!target || permissions(me,target).request!=="available")
      return res.status(403).json({error:"Solicitação indisponível."});
    const count=db.prepare("SELECT COUNT(*) AS n FROM chat_requests WHERE sender_id=? AND created_at>?")
      .get(me,new Date(Date.now()-86400000).toISOString());
    if (count.n>=10) return res.status(429).json({error:"Limite diário de solicitações atingido."});
    db.prepare("INSERT OR IGNORE INTO chat_requests VALUES (?,?,'pending',?)").run(me,target.id,now());
    onChange(target.id);
    res.json(permissions(me,target));
  });
  app.get("/api/me/chat-requests",auth,protectedResponse,(req,res) => {
    if (!req.account.chat_requests_only) return res.json([]);
    const rows=db.prepare(`SELECT u.id,u.name,u.username FROM chat_requests r JOIN users u ON u.id=r.sender_id
      WHERE receiver_id=? AND state='pending' ORDER BY r.created_at LIMIT 50`).all(req.user.id);
    res.json(rows.filter((row) => !restriction(getUser(row.id))));
  });
  app.patch("/api/me/chat-requests/:id",auth,protectedResponse,(req,res) => {
    const state=req.body?.state;
    if (!["accepted","denied"].includes(state)) throw invalid("Decisão inválida.");
    if (!req.account.chat_requests_only || !db.prepare(`UPDATE chat_requests SET state=?
       WHERE sender_id=? AND receiver_id=? AND state='pending'`).run(state,req.params.id,req.user.id).changes)
      return res.status(404).json({error:"Solicitação indisponível."});
    onChange(req.user.id);
    if (state==="accepted") onChange(req.params.id);
    res.sendStatus(204);
  });
  app.put("/api/messages/activity/:id", auth, protectedResponse, async (req, res) => {
    const mode = req.body?.mode;
    if (!["typing","recording","idle"].includes(mode)) throw invalid("Atividade inválida.");
    const me = req.user.id, other = getUser(req.params.id);
    if (req.account.show_activity && other && me !== other.id && canSend(me,other) && canSend(other.id,req.account)
        && hasChat.get(me,other.id,other.id,me)) {
      const prior = activity.local(me);
      const at = Date.now();
      if (!prior || at - prior.at >= 900 || mode === "idle") {
        await activity.set(me,{mode,at,to:other.id,epoch:req.account.activity_epoch,
          recipientEpoch:other.activity_epoch});
        if (mode !== "idle" || prior?.mode !== "idle" || at-prior.at>45000) onChange(other.id);
      }
    }
    res.sendStatus(204);
  });
  app.get("/api/messages/permissions/:id", auth, protectedResponse, async (req, res) => {
    const candidate = getUser(req.params.id);
    const eligible = candidate?.show_activity && canSend(req.user.id,candidate) && canSend(candidate.id,req.account);
    const state = eligible && await activity.get(candidate.id);
    // Re-check the session and both users' privacy after any network wait.
    auth(req,res,() => {
      const other = getUser(req.params.id);
      if (!other) return res.status(404).json({ error: "Conversa indisponível." });
      const result = permissions(req.user.id, other);
      if (result.canSend && canSend(other.id,req.account) && other.id !== req.user.id) {
        if (req.account.show_activity) result.broadcast = true;
        if (other.show_activity && state && state.to === req.user.id &&
            state.epoch === other.activity_epoch && state.recipientEpoch === req.account.activity_epoch)
          result.activity = { mode: state.mode, at: state.at };
      }
      res.json(result);
    });
  });
  app.put("/api/messages/blocks/:id", auth, protectedResponse, (req, res) => {
    const other = getUser(req.params.id);
    if (!other || other.id === req.user.id) throw invalid("Esta conta não pode ser bloqueada.");
    db.prepare("INSERT OR IGNORE INTO message_blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)")
      .run(req.user.id, other.id, now());
    db.prepare("DELETE FROM chat_requests WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)")
      .run(req.user.id,other.id,other.id,req.user.id);
    onChange(req.user.id);
    res.json(permissions(req.user.id, other));
  });
  app.delete("/api/messages/blocks/:id", auth, protectedResponse, (req, res) => {
    db.prepare("DELETE FROM message_blocks WHERE blocker_id=? AND blocked_id=?").run(req.user.id, req.params.id);
    onChange(req.user.id);
    const other = getUser(req.params.id);
    res.json(other ? permissions(req.user.id, other) : { canSend: false, blockedByMe: false });
  });
  return canSend;
}
