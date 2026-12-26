import { protectSchedule } from "./security/scheduled-messages.js";
import { installMessageReports } from "./message-reports.js";
import { installSealed } from "./message-sealed.js";
import { installCalls } from "./message-calls.js";
import { installOnce } from "./message-once.js";

export function installChatActions(app, options) {
  const { db, auth, uploadDir, liveEvents, text, invalid, canSendMessage, getUser, now, id, restriction,
    serializeMessage, saveMessage, notify } = options;
  db.transaction(() => {
    const cols = new Set(db.prepare("PRAGMA table_info(messages)").all().map((column) => column.name));
    for (const column of ["edited_at", "deleted_at", "expires_at", "delivered_at"]) {
      if (!cols.has(column)) db.exec(`ALTER TABLE messages ADD COLUMN ${column} TEXT`);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_chat_expire ON messages(expires_at) WHERE expires_at IS NOT NULL;
      CREATE TABLE IF NOT EXISTS chat_marks (
        owner_id TEXT REFERENCES users(id) ON DELETE CASCADE, message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
        hidden INTEGER DEFAULT 0, favorite INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, emoji TEXT DEFAULT '',
        PRIMARY KEY(owner_id,message_id)
      );
      CREATE INDEX IF NOT EXISTS idx_chat_marks_message ON chat_marks(message_id);
      CREATE TABLE IF NOT EXISTS chat_view (
        owner_id TEXT REFERENCES users(id) ON DELETE CASCADE, contact_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        archived INTEGER DEFAULT 0, wallpaper TEXT DEFAULT 'plain',
        PRIMARY KEY(owner_id,contact_id)
      );
      CREATE TABLE IF NOT EXISTS chat_revisions (
        left_id TEXT REFERENCES users(id) ON DELETE CASCADE, right_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        revision INTEGER DEFAULT 1, PRIMARY KEY(left_id,right_id)
      );
    `);
  })();

  const bump = db.prepare(`INSERT INTO chat_revisions(left_id,right_id) VALUES (?,?)
    ON CONFLICT DO UPDATE SET revision=revision+1`);
  const version = db.prepare("SELECT revision FROM chat_revisions WHERE left_id=? AND right_id=?");
  const changed = (a, b) => bump.run(...[a,b].sort());
  const revision = (a, b) => String(version.get(...[a,b].sort())?.revision ?? 0);
  installCalls(app,options);
  const sealed = installSealed(app,options);
  const once = installOnce(app, { db, auth, uploadDir, invalid, liveEvents, changed });
  const marks = db.prepare("SELECT * FROM chat_marks WHERE message_id=?");
  const member = db.prepare(`SELECT * FROM messages WHERE id=? AND (sender_id=? OR receiver_id=?)`);
  const noAccess = db.prepare("SELECT 1 FROM chat_marks WHERE owner_id=? AND message_id=? AND hidden=1");
  const hidden = (me, key) => !!noAccess.get(me,key);
  const absent = (res) => res.status(404).json({ error: "Mensagem indisponível." });
  const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
  function describe(row, me) {
    if (row.deleted_at || hidden(me,row.id) || (row.expires_at && row.expires_at <= now())) {
      return { id: row.id, sender_id: row.sender_id, created_at: row.created_at, removed: true };
    }
    const flags = marks.all(row.id);
    const mine = flags.find((flag) => flag.owner_id === me);
    const { body_sealed, ...message } = row;
    if (body_sealed !== undefined) message.text = options.bodies.open(row);
    const envelope = sealed.read(row.id);
    if (envelope?.ciphertext) message.sealed = envelope;
    for (const key of ["deleted_at","delivered_at","expires_at","edited_at"]) {
      if (message[key] == null) delete message[key];
    }
    if (mine?.favorite) message.favorite = true;
    if (mine?.pinned) message.pinned = true;
    if (mine?.emoji) message.reaction = mine.emoji;
    const reactions = flags.filter((flag) => flag.emoji).map((flag) => flag.emoji);
    if (reactions.length) message.reactions = reactions;
    if (message.receiver_id !== me && message.read_at && !getUser(message.receiver_id)?.show_receipts) {
      message.read_at = null;
    }
    return once.describe(message);
  }
  function notifyPair({sender_id,receiver_id}) {
    changed(sender_id, receiver_id);
    for (const user of new Set([sender_id,receiver_id])) liveEvents.signal(user, "messages");
  }
  const redact = db.transaction((row) => {
    db.prepare("UPDATE messages SET text='',body_sealed=NULL,deleted_at=?,expires_at=NULL,reply_to_id=NULL WHERE id=?").run(now(), row.id);
    db.prepare("DELETE FROM chat_marks WHERE message_id=?").run(row.id);
    db.prepare("DELETE FROM message_attachments WHERE message_id=?").run(row.id);
    sealed.clear(row.id);
    once.revoke(row.id);
    notifyPair(row);
  });
  installMessageReports(app,options,redact);
  const changeMark = {
    favorite: db.prepare("UPDATE chat_marks SET favorite=? WHERE owner_id=? AND message_id=?"),
    pinned: db.prepare("UPDATE chat_marks SET pinned=? WHERE owner_id=? AND message_id=?"),
    reaction: db.prepare("UPDATE chat_marks SET emoji=? WHERE owner_id=? AND message_id=?"),
    hide: db.prepare("UPDATE chat_marks SET hidden=?,favorite=0,pinned=0 WHERE owner_id=? AND message_id=?"),
  };
  const modify = db.transaction((me, key, body) => {
    const row = member.get(key,me,me);
    const action = body?.action;
    const value = body?.value;
    if (!row || row.deleted_at || hidden(me,key) || (row.expires_at && row.expires_at <= now())) return null;
    const other = row.sender_id === me ? row.receiver_id : row.sender_id;
    if (action === "delete" || action === "edit") {
      if (row.sender_id !== me) return null;
      if (action === "delete") {
        redact(row);
        return serializeMessage(member.get(key,me,me),me);
      }
      if (!canSendMessage(me,getUser(other))) return null;
      if (sealed.read(key)) throw invalid("Texto protegido não pode ser editado.");
      const next = text(value,"Mensagem",5000,{ required: true });
      db.prepare("UPDATE messages SET body_sealed=?,edited_at=? WHERE id=?").run(options.bodies.seal(row,next),now(),key);
    } else {
      if (!Object.hasOwn(changeMark,action)) throw invalid("Ação desconhecida.");
      if (action === "reaction") {
        if (!canSendMessage(me,getUser(other))) return null;
        if (!["","❤️","👍","😂","😮","😢","🙏"].includes(value)) throw invalid("Escolha um emoji da lista.");
      } else if (typeof value !== "boolean" || (action === "hide" && !value)) throw invalid("Opção inválida.");
      db.prepare("INSERT OR IGNORE INTO chat_marks(owner_id,message_id) VALUES (?,?)").run(me,key);
      changeMark[action].run(action === "reaction" ? value : Number(value),me,key);
    }
    if (["edit", "reaction"].includes(action)) notifyPair(row);
    else { changed(me,other); liveEvents.signal(me,"messages"); }
    return serializeMessage(member.get(key,me,me),me);
  });
  app.patch("/api/messages/item/:id", noStore,auth,(req,res) => {
    const updated = modify.immediate(req.user.id,req.params.id,req.body);
    return updated ? res.json(updated) : absent(res);
  });
  app.post("/api/messages/:contact/refresh", noStore,auth,(req,res) => {
    const me = req.user.id, contact = req.params.contact, ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 100 || ids.some((key) => typeof key !== "string" || key.length > 128))
      throw invalid("Página inválida.");
    res.json(ids.map((key) => member.get(key,me,me)).filter((row) => row &&
      (row.sender_id === me ? row.receiver_id : row.sender_id) === contact).map((row) => serializeMessage(row,me)));
  });
  app.get("/api/messages/:contact/marked", noStore,auth,(req,res) => {
    const rows = db.prepare(`SELECT m.* FROM chat_marks t JOIN messages m ON m.id=t.message_id
      WHERE t.owner_id=@me AND t.hidden=0 AND (t.favorite OR t.pinned) AND
      ((m.sender_id=@me AND m.receiver_id=@other) OR (m.sender_id=@other AND m.receiver_id=@me))
      ORDER BY t.pinned DESC, m.rowid DESC LIMIT 100`).all({ me:req.user.id,other:req.params.contact });
    res.json(rows.map((row) => serializeMessage(row,req.user.id)).filter((row) => !row.removed));
  });
  app.patch("/api/conversations/:id/view",noStore,auth,(req,res) => {
    const me = req.user.id, contact = req.params.id;
    if (!getUser(contact)) return absent(res);
    const { archived, wallpaper } = req.body ?? {};
    if (archived !== undefined && typeof archived !== "boolean") throw invalid("Arquivo inválido.");
    if (wallpaper !== undefined && !["plain","dots","grid","lines"].includes(wallpaper)) throw invalid("Fundo inválido.");
    db.prepare("INSERT OR IGNORE INTO chat_view(owner_id,contact_id) VALUES (?,?)").run(me,contact);
    db.prepare(`UPDATE chat_view SET archived=COALESCE(?,archived),wallpaper=COALESCE(?,wallpaper)
       WHERE owner_id=? AND contact_id=?`).run(archived == null ? null : Number(archived),wallpaper ?? null,me,contact);
    liveEvents.signal(me,"inbox");
    res.sendStatus(204);
  });
  const delivery = db.prepare(`UPDATE messages SET delivered_at=? WHERE receiver_id=? AND delivered_at IS NULL
    AND read_at IS NULL AND sender_id<>receiver_id RETURNING sender_id`);
  function delivered(me) {
    for (const sender of new Set(delivery.all(now(),me).map((row) => row.sender_id))) {
      changed(me,sender);
      liveEvents.signal(sender,"messages");
    }
  }

  const schedule = protectSchedule(db,options.vault);
  const pending = db.prepare("SELECT * FROM chat_schedule WHERE failed=0 AND send_at<=? ORDER BY send_at LIMIT 30");
  const expire = db.prepare("SELECT * FROM messages WHERE expires_at<=? LIMIT 100");
  const processJobs = db.transaction(() => {
    for (const row of expire.all(now())) redact(row);
    for (const job of pending.all(now())) {
      const { sender_id,receiver_id } = job;
      const text = schedule.read(job);
      if (!text || restriction(getUser(sender_id)) || !canSendMessage(sender_id,getUser(receiver_id))) {
        db.prepare("UPDATE chat_schedule SET failed=1 WHERE id=?").run(job.id);
        liveEvents.signal(sender_id,"messages");
        continue;
      }
      const message = { id: job.id,sender_id,receiver_id,text,created_at:now(),read_at:null };
      saveMessage(message,null,null);
      db.prepare("DELETE FROM chat_schedule WHERE id=?").run(job.id);
      notify(message);
    }
  });
  const timer = setInterval(() => {
    if (!db.open) return clearInterval(timer);
    try { processJobs.immediate(); } catch (error) { console.error("chat_jobs", error.code ?? "failure"); }
  }, 5000);
  timer.unref();
  app.post("/api/messages/:contact/schedule",noStore,auth,(req,res) => {
    const me=req.user.id, other = getUser(req.params.contact);
    if (!other || !canSendMessage(me,other)) return absent(res);
    const message = text(req.body?.text,"Mensagem",5000,{required:true});
    const key = req.get("X-Message-Key");
    const stamp = Date.parse(req.body.sendAt);
    if (!Number.isFinite(stamp) || stamp < Date.now()+5000 || stamp > Date.now()+90*86400000 ||
      !/^[a-f0-9]{32}$/.test(key ?? "")) throw invalid("Escolha uma data futura até 90 dias.");
    const at = new Date(stamp).toISOString();
    const accepted = db.transaction(() => {
      const previous = db.prepare("SELECT * FROM chat_schedule WHERE sender_id=? AND client_key=?").get(me,key);
      if (previous) return previous.send_at === at && previous.receiver_id === other.id && schedule.read(previous) === message;
      if (db.prepare("SELECT COUNT(*) AS n FROM chat_schedule WHERE sender_id=?").get(me).n >= 100)
        throw invalid("Limite de 100 agendamentos.");
      const row = {id:id(), sender_id:me, receiver_id:other.id, send_at:at, client_key:key};
      db.prepare(`INSERT INTO chat_schedule(id,sender_id,receiver_id,text,send_at,client_key,sealed)
        VALUES (@id,@sender_id,@receiver_id,'',@send_at,@client_key,@sealed)`)
        .run({...row,sealed:schedule.seal(row,message)});
      return true;
    }).immediate();
    if (!accepted) return res.status(409).json({error:"Este agendamento já foi enviado com outras opções."});
    res.sendStatus(204);
  });
  app.get("/api/messages/:contact/schedule",noStore,auth,(req,res) => {
    res.json(db.prepare(`SELECT * FROM chat_schedule WHERE sender_id=? AND receiver_id=? ORDER BY send_at`)
      .all(req.user.id,req.params.contact).map(row => {
        const text = schedule.read(row);
        return {id:row.id,text:text ?? "",send_at:row.send_at,failed:text ? row.failed : 1};
      }));
  });
  app.delete("/api/messages/schedule/:id",noStore,auth,(req,res) => {
    if (!db.prepare("DELETE FROM chat_schedule WHERE id=? AND sender_id=?").run(req.params.id,req.user.id).changes) return absent(res);
    res.sendStatus(204);
  });
  return { describe, once, hidden, changed, revision, delivered };
}
