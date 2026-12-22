import { protectMessages } from "./security/message-body.js";
import { rejectRepeated } from "./security/spam.js";
import crypto from "crypto";
import fs from "fs";
import { installMessagePrivacy } from "./message-privacy.js";
import { installMessagePages } from "./message-pages.js";
import { createMessageReplies } from "./message-replies.js";
import { installMessageSearch } from "./message-search.js";
import { installMessageAttachments } from "./message-attachments.js";
import { restriction } from "./moderation.js";
import { verifyUpload } from "./upload-safety.js";
import { installChatActions } from "./message-actions.js";

export function installMessageRoutes(app, {
  UPLOAD_DIR, liveEvents, db, invalid, text, bodyText, now, id, getUser,
  createNotification, repetitionDelay, auth, upload, insertFile, vault
}) {
  const bodies = protectMessages(db,vault);
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_unread_inbox ON messages(receiver_id,sender_id) WHERE read_at IS NULL");
  db.exec(`CREATE TABLE IF NOT EXISTS chat_pins (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (owner_id,contact_id)
  );
  CREATE TABLE IF NOT EXISTS chat_notification_mutes (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (owner_id,contact_id)
  )`);
  const chatPinExists = db.prepare("SELECT 1 FROM chat_pins WHERE owner_id=? AND contact_id=?");
  const chatPinCount = db.prepare("SELECT COUNT(*) AS count FROM chat_pins WHERE owner_id=?");
  const chatPinAdd = db.prepare("INSERT INTO chat_pins (owner_id,contact_id) VALUES (?,?)");
  const chatPinRemove = db.prepare("DELETE FROM chat_pins WHERE owner_id=? AND contact_id=?");
  const existingChatPair = db.prepare(`SELECT 1 FROM messages
    WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`);
  const addChatPin = db.transaction((me, other) => {
    if (!existingChatPair.get(me, other, other, me)) return 404;
    if (chatPinExists.get(me, other)) return 204;
    if (chatPinCount.get(me).count >= 5) return 409;
    chatPinAdd.run(me, other);
    return 201;
  });
  app.put("/api/conversations/:id/pin", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const me = req.user.id;
    const outcome = addChatPin.immediate(me, req.params.id);
    if (outcome === 404) return res.status(404).json({ error: "Conversa não encontrada." });
    if (outcome === 409) return res.status(409).json({ error: "Você pode fixar até 5 conversas. Desafixe uma para fixar outra." });
    if (outcome === 201) liveEvents.signal(me, "inbox");
    return res.sendStatus(204);
  });
  app.delete("/api/conversations/:id/pin", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (chatPinRemove.run(req.user.id, req.params.id).changes) liveEvents.signal(req.user.id, "inbox");
    return res.sendStatus(204);
  });
  const chatIsMuted = db.prepare("SELECT 1 FROM chat_notification_mutes WHERE owner_id=? AND contact_id=?");
  const muteChat = db.prepare("INSERT OR IGNORE INTO chat_notification_mutes (owner_id,contact_id) VALUES (?,?)");
  const unmuteChat = db.prepare("DELETE FROM chat_notification_mutes WHERE owner_id=? AND contact_id=?");
  app.put("/api/conversations/:id/mute", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const me = req.user.id;
    const other = req.params.id;
    if (other === me || !existingChatPair.get(me, other, other, me))
      return res.status(404).json({ error: "Conversa não encontrada." });
    if (muteChat.run(me, other).changes) liveEvents.signal(me, "inbox");
    return res.sendStatus(204);
  });
  app.delete("/api/conversations/:id/mute", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (unmuteChat.run(req.user.id, req.params.id).changes) liveEvents.signal(req.user.id, "inbox");
    return res.sendStatus(204);
  });
  const unreadConversations = db.prepare(`SELECT COUNT(DISTINCT sender_id) AS count FROM messages
    WHERE receiver_id=? AND sender_id<>receiver_id AND read_at IS NULL`);
  app.get("/api/conversations/unread", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store").json(unreadConversations.get(req.user.id));
  });
  app.get("/api/conversations", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    chatActions.delivered(req.user.id);
    const rows = db.prepare(`SELECT u.id,u.name,u.username,u.avatar_url,
      v.archived,v.wallpaper,(p.contact_id IS NOT NULL) AS pinned,
      (m.contact_id IS NOT NULL) AS muted,
      CASE WHEN m2.deleted_at IS NOT NULL OR m2.expires_at<=@now OR
          EXISTS (SELECT 1 FROM chat_marks k WHERE k.owner_id=@me AND k.message_id=m2.id AND k.hidden=1)
        THEN 'removed' WHEN EXISTS (SELECT 1 FROM chat_sealed WHERE message_id=m2.id)
        THEN 'sealed' WHEN m2.body_sealed IS NULL THEN 'attachment' ELSE 'text' END lastKind,
      m2.created_at lastAt,m2.id message_id,m2.sender_id,m2.receiver_id,m2.body_sealed,
      (SELECT COUNT(*) FROM messages incoming WHERE incoming.sender_id=u.id
        AND incoming.receiver_id=@me AND incoming.sender_id<>@me AND incoming.read_at IS NULL) unreadCount
      FROM users u JOIN messages m2 ON m2.rowid=(
        SELECT item FROM (SELECT rowid AS item,created_at FROM messages WHERE sender_id=u.id AND receiver_id=@me
        UNION ALL SELECT rowid,created_at FROM messages WHERE sender_id=@me AND receiver_id=u.id
        ORDER BY created_at DESC,item DESC LIMIT 1))
      LEFT JOIN chat_view v ON v.owner_id=@me AND v.contact_id=u.id
      LEFT JOIN chat_pins p ON p.owner_id=@me AND p.contact_id=u.id
      LEFT JOIN chat_notification_mutes m ON m.owner_id=@me AND m.contact_id=u.id
      WHERE u.id IN (SELECT receiver_id FROM messages WHERE sender_id=@me
        UNION SELECT sender_id FROM messages WHERE receiver_id=@me)
      ORDER BY pinned DESC,p.rowid DESC,lastAt DESC,u.id`).all({ me: req.user.id, now: now() });
    const labels = {removed:"Mensagem removida",sealed:"Mensagem protegida",attachment:"Enviou um anexo"};
    res.json(rows.map(({message_id,sender_id,receiver_id,body_sealed,...row}) => ({
      ...row,
      lastText: row.lastKind === "text"
        ? bodies.open({id:message_id,sender_id,receiver_id,created_at:row.lastAt,body_sealed})
        : labels[row.lastKind],
      archived: Boolean(row.archived), pinned: Boolean(row.pinned), muted: Boolean(row.muted),
    })));
  });
  const canSendMessage = installMessagePrivacy(app, {
    db, auth, getUser, restriction, invalid, now,
    onChange: (userId) => liveEvents.signal(userId, "messages"),
  });
  const chatActions = installChatActions(app, { bodies, vault, db, auth, uploadDir: UPLOAD_DIR, liveEvents, text, invalid, getUser,
    canSendMessage, now, id, restriction, serializeMessage, saveMessage: (...args) => sendChatMessage(...args), notify: notifyChat });
  const messageReplies = createMessageReplies(db);

  const insertChatMessage = db.prepare(
    "INSERT INTO messages (id,sender_id,receiver_id,text,body_sealed,created_at,reply_to_id) VALUES (@id,@sender_id,@receiver_id,'',@body,@created_at,@replyId)",
  );
  const sendChatMessage = db.transaction((message, replyId, fileId) => {
    if (fileId !== null && !messageAttachments.owns(fileId, message.sender_id)) return false;
    insertChatMessage.run({ ...message, body:bodies.seal(message,message.text), replyId });
    if (fileId !== null) messageAttachments.add(message.id, fileId);
    return true;
  });
  const messageAttachments = installMessageAttachments(app, { db, auth, uploadDir: UPLOAD_DIR, liveEvents, getUser, text, invalid,
    onRevoke: (a,b) => chatActions.changed(a,b) });
  function serializeMessage(row, me = row.sender_id) {
    const message = chatActions.describe(row, me);
    if (message.removed) return message;
    return messageAttachments.withAttachment(messageReplies.withReply(message, me));
  }
  const chatOriginal = db.prepare(`SELECT id,sender_id,chat_open_body(id,sender_id,receiver_id,created_at,body_sealed) AS text,created_at FROM messages WHERE id=? AND deleted_at IS NULL
    AND (expires_at IS NULL OR expires_at>?)
    AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))`);
  app.get("/api/messages/:userId/original/:messageId", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const me = req.user.id;
    const { userId: other, messageId } = req.params;
    const row = !chatActions.hidden(me,messageId) && chatOriginal.get(messageId, now(), me, other, other, me);
    if (!row) return res.status(404).json({ error: "A mensagem original não está disponível nesta conversa." });
    const file = messageAttachments.withAttachment(row).attachment;
    return res.json({ ...row, ...(file && { attachment: file.unavailable ? { unavailable: true } : { name: file.name } }) });
  });
  installMessagePages(app, { db, auth, getUser, invalid, now, serializeMessage, revision: chatActions.revision,
    onRead: (userId, other) => {
      chatActions.changed(userId, other);
      liveEvents.signal(userId, "inbox");
      if (userId !== other) liveEvents.signal(other, "messages");
    },
  });
  installMessageSearch(app, { db, auth, getUser, text, invalid });
  function prepareChatMessage(req, res) {
    const to = text(req.body?.to, "Destinatário", 100, { required: true });
    const messageText = bodyText(req.body || {}, "text", "", "Mensagem", 5000);
    const other = getUser(to);
    if (!other) {
      res.status(400).json({ error: "Destinatário e mensagem são obrigatórios." });
      return null;
    }
    const replyId = req.body.replyToId;
    let replyTo = null;
    if (replyId !== undefined && replyId !== null) {
      if (typeof replyId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(replyId) ||
          !(replyTo = messageReplies.find(replyId, req.user.id, other.id))) {
        res.status(400).json({ code: "MESSAGE_REPLY_INVALID", error: "Só dá para responder a mensagens desta conversa." });
        return null;
      }
    }
    return { other, replyTo, message: {
      id: id(), sender_id: req.user.id, receiver_id: other.id, text: messageText,
      created_at: now(), read_at: null,
    } };
  }
  function chatSendAllowed(req, res, other) {
    if (canSendMessage(req.user.id, other)) return true;
    res.status(403).json({ code: "MESSAGE_UNAVAILABLE", error: "Esta conversa não está aceitando novas mensagens." });
    return false;
  }
  function notifyChat(message) {
    if (!chatIsMuted.get(message.receiver_id, message.sender_id))
      createNotification(message.receiver_id, message.sender_id, "message", "enviou uma mensagem.");
    for (const person of new Set([message.receiver_id, message.sender_id])) liveEvents.signal(person, "messages");
  }
  function chatMessageSent({ message, replyTo }, res) {
    notifyChat(message);
    res.status(201).json(serializeMessage({...message, reply_to_id: replyTo?.id}));
  }
  db.exec(`CREATE TABLE IF NOT EXISTS chat_send_receipts (
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    send_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    PRIMARY KEY(sender_id,send_key)
  );
  CREATE INDEX IF NOT EXISTS idx_chat_send_message ON chat_send_receipts(message_id)`);
  const chatSendReceipt = db.prepare(`SELECT r.payload_hash, m.* FROM chat_send_receipts r
    JOIN messages m ON m.id=r.message_id AND m.sender_id=r.sender_id
    WHERE r.sender_id=? AND r.send_key=?`);
  const addChatSendReceipt = db.prepare("INSERT INTO chat_send_receipts(sender_id,send_key,payload_hash,message_id) VALUES (?,?,?,?)");
  const forwardSource = db.prepare(`SELECT chat_open_body(m.id,m.sender_id,m.receiver_id,m.created_at,m.body_sealed) AS text,m.sender_id,a.file_id FROM messages m
    LEFT JOIN message_attachments a ON a.message_id=m.id
    WHERE m.id=@id AND (m.sender_id=@me OR m.receiver_id=@me)
      AND m.deleted_at IS NULL AND m.expires_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM chat_marks WHERE owner_id=@me AND message_id=m.id AND hidden=1)
      AND NOT EXISTS(SELECT 1 FROM chat_once WHERE message_id=m.id)
      AND NOT EXISTS(SELECT 1 FROM chat_sealed WHERE message_id=m.id)
      AND NOT EXISTS(SELECT 1 FROM message_blocks WHERE
        (blocker_id=m.sender_id AND blocked_id=m.receiver_id) OR
        (blocker_id=m.receiver_id AND blocked_id=m.sender_id))`);
  const sendChatOnce = db.transaction((message, replyId, fileId, key, ttl, forward) => {
    if (forward) {
      const row=forwardSource.get({id:forward.id,me:message.sender_id});
      if (!row || row.text!==message.text || (forward.file && (!row.file_id || row.sender_id!==message.sender_id)))
        return {unavailable:true};
      if (forward.file) fileId=row.file_id;
    }
    const fingerprint = key && crypto.createHash("sha256")
      .update(JSON.stringify([message.receiver_id, message.text, replyId, fileId, ...(ttl ? [ttl] : []), ...(forward ? [forward.id] : [])])).digest("hex");
    const prior = key && chatSendReceipt.get(message.sender_id, key);
    if (prior) {
      const { payload_hash, ...row } = prior;
      return payload_hash === fingerprint ? { prior: row } : { conflict: true };
    }
    const wait = message.receiver_id !== message.sender_id && repetitionDelay(message.sender_id, message.text);
    if (wait) return { wait };
    if (!sendChatMessage(message, replyId, fileId)) return { missingFile: true };
    if (ttl) {
      message.expires_at = new Date(Date.now() + ttl*1000).toISOString();
      db.prepare("UPDATE messages SET expires_at=? WHERE id=?").run(message.expires_at,message.id);
    }
    if (key) addChatSendReceipt.run(message.sender_id, key, fingerprint, message.id);
    return {};
  });
  app.post("/api/messages", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const key = req.get("X-Message-Key");
    if (key !== undefined && !/^[a-f0-9]{32}$/.test(key))
      throw invalid("Identificador de envio inválido.");
    const fileId = req.body?.attachmentFileId ?? null;
    if (fileId !== null && (typeof fileId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)))
      throw invalid("Arquivo inválido.");
    const prepared = prepareChatMessage(req, res);
    if (!prepared) return;
    const forward=req.body.forwardId===undefined ? null : {id:req.body.forwardId,file:req.body.forwardFile??false};
    if (forward && (typeof forward.id!=="string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(forward.id)
      || typeof forward.file!=="boolean" || fileId || prepared.replyTo || req.body.ttl))
      throw invalid("Encaminhamento inválido.");
    if (!prepared.message.text && fileId === null && !forward?.file) throw invalid("Escreva uma mensagem ou escolha um arquivo.");
    if (!chatSendAllowed(req, res, prepared.other)) return;
    const ttl = req.body.ttl ?? 0;
    if (![0,60,3600,86400].includes(ttl) || (ttl && (fileId || prepared.replyTo))) throw invalid("Envie texto simples para usar o temporizador.");
    const result = sendChatOnce.immediate(prepared.message, prepared.replyTo?.id ?? null, fileId, key, ttl, forward);
    if (result.unavailable) return res.status(409).json({error:"A mensagem mudou ou não está disponível para encaminhamento."});
    if (result.conflict)
      return res.status(409).json({ error: "Esse envio já foi concluído com outra mensagem. Confira a conversa." });
    if (result.wait) return rejectRepeated(res, result.wait);
    if (result.missingFile)
      return res.status(404).json({ error: "Arquivo não encontrado entre os teus arquivos." });
    if (result.prior) return res.json(serializeMessage(result.prior));
    chatMessageSent(prepared, res);
  });

  db.exec(`CREATE TABLE IF NOT EXISTS chat_upload_receipts (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    upload_key TEXT NOT NULL,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    PRIMARY KEY(owner_id,upload_key)
  );
  CREATE INDEX IF NOT EXISTS idx_chat_upload_message ON chat_upload_receipts(message_id)`);
  const chatUploadReceipt = db.prepare(`SELECT m.* FROM chat_upload_receipts r
    JOIN messages m ON m.id=r.message_id AND m.sender_id=r.owner_id
    WHERE r.owner_id=? AND r.upload_key=?`);
  const addChatUploadReceipt = db.prepare("INSERT INTO chat_upload_receipts(owner_id,upload_key,message_id) VALUES (?,?,?)");
  const sendNewChatFile = db.transaction((prepared, file, key, temporary, savedPath) => {
    const prior = chatUploadReceipt.get(file.owner_id, key);
    if (prior) return prior;
    if (!temporary) insertFile(file);
    if (!sendChatMessage(prepared.message, prepared.replyTo?.id ?? null, temporary ? null : file.id)) throw new Error("Anexo não foi gravado.");
    if (temporary) savedPath.value = chatActions.once.store(prepared.message,file,savedPath.value);
    addChatUploadReceipt.run(file.owner_id, key, prepared.message.id);
    return null;
  });
  app.post("/api/messages/upload", auth, (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (!/^[a-f0-9]{32}$/.test(req.get("X-Upload-Key") || "")) return next(invalid("Identificador de envio inválido."));
    next();
  }, upload.single("file"), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Selecione um arquivo do aparelho." });
    let committed = false;
    const savedPath = { value: req.file.path };
    try {
      const temporary = req.body.once === "1";
      if (req.body.once !== undefined && !temporary) throw invalid("Modo de envio inválido.");
      const verified = await verifyUpload(req.file);
      const prepared = prepareChatMessage(req, res);
      if (!prepared || !chatSendAllowed(req, res, prepared.other)) return;
      const file = {
        id: id(), owner_id: req.user.id,
        original_name: text(req.file.originalname, "Nome do arquivo", 255, { required: true }),
        stored_name: req.file.filename, mime_type: verified.mimetype, size_bytes: verified.size, sha256: verified.sha256,
        visibility: "private", folder: "", description: "", tags: "", created_at: now(),
      };
      const prior = sendNewChatFile.immediate(prepared, file, req.get("X-Upload-Key"), temporary, savedPath);
      if (prior) {
        if (temporary !== chatActions.once.exists(prior.id) || prior.receiver_id !== prepared.other.id || bodies.open(prior) !== prepared.message.text ||
            prior.reply_to_id !== (prepared.replyTo?.id ?? null))
          return res.status(409).json({ error: "Esse envio já foi concluído com outra mensagem. Confira a conversa." });
        return res.json(serializeMessage(prior));
      }
      committed = true;
      chatMessageSent(prepared, res);
    } finally {
      if (!committed) fs.rmSync(savedPath.value, { force: true });
    }
  });
  return { canSendMessage };
}
