import { limiter } from "./security/transport.js";

const maxAttachment = 384 * 1024;
const quota = 8 * 1024 * 1024;
const keyPattern = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\r?\n[\r\na-zA-Z0-9+/=]+-----END PGP PUBLIC KEY BLOCK-----$/;
const messagePattern = /^-----BEGIN PGP MESSAGE-----\r?\n[\r\na-zA-Z0-9+/=]+-----END PGP MESSAGE-----(?:\r?\n)?$/;

export function installSealed(app,{db,auth,getUser,canSendMessage,saveMessage,notify,invalid,text,id,now}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_public_keys(
      owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      armored TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_sealed(
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      nonce TEXT NOT NULL, ciphertext TEXT, UNIQUE(owner_id,nonce)
    );
    CREATE TABLE IF NOT EXISTS chat_sealed_files(
      message_id TEXT PRIMARY KEY REFERENCES chat_sealed(message_id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      armored TEXT NOT NULL, bytes INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sealed_files_owner ON chat_sealed_files(owner_id,bytes);
  `);
  const key = db.prepare("SELECT armored FROM chat_public_keys WHERE owner_id=?");
  const envelope = db.prepare("SELECT nonce,ciphertext FROM chat_sealed WHERE message_id=?");
  const noStore = (_req,res,next) => {res.set("Cache-Control","private, no-store"); next();};
  const denied = (res) => res.status(403).json({error:"Conversa indisponível para novas mensagens protegidas."});
  const registered = (res) => res.status(409).json({error:"Esta conta já tem uma chave. Importe a cópia original."});
  // Never accept private keys or allow replacement via a compromised login alone.
  app.put("/api/me/chat-key",auth,noStore,(req,res) => {
    const armored = text(req.body?.publicKey,"Chave pública",8192,{required:true});
    if (!keyPattern.test(armored)) throw invalid("Envie uma chave pública válida.");
    db.prepare("INSERT OR IGNORE INTO chat_public_keys(owner_id,armored) VALUES (?,?)").run(req.user.id,armored);
    if (key.get(req.user.id).armored !== armored) return registered(res);
    res.sendStatus(204);
  });
  // Apply the same participant, expiry and per-viewer visibility rules when
  // reopening a cached envelope and when fetching the separate binary payload.
  const visible = `JOIN messages m ON m.id=s.message_id
    WHERE s.message_id=@message AND s.ciphertext IS NOT NULL AND m.deleted_at IS NULL
      AND (m.expires_at IS NULL OR m.expires_at>@now)
      AND ((m.sender_id=@me AND m.receiver_id=@peer) OR (m.sender_id=@peer AND m.receiver_id=@me))
      AND NOT EXISTS (SELECT 1 FROM chat_marks WHERE message_id=m.id AND owner_id=@me AND hidden=1)`;
  const visibleEnvelope = db.prepare("SELECT s.nonce FROM chat_sealed s "+visible);
  const visibleFile = db.prepare(`SELECT f.armored FROM chat_sealed_files f
    JOIN chat_sealed s ON s.message_id=f.message_id ${visible}`);
  app.get("/api/messages/:contact/keys",auth,noStore,(req,res) => {
    const me=req.user.id, other=getUser(req.params.contact);
    if (!other || !canSendMessage(me,other)) return denied(res);
    let nonce;
    if (req.query.messageId !== undefined) {
      const message=text(req.query.messageId,"Mensagem",100,{required:true});
      nonce=visibleEnvelope.get({me,peer:other.id,message,now:now()})?.nonce;
      if (!nonce) return res.status(404).json({error:"Mensagem protegida indisponível."});
    }
    res.json({supportsExpiry:true,supportsVisibility:true,nonce,
      mine:key.get(me)?.armored || null,theirs:key.get(other.id)?.armored || null});
  });
  app.get("/api/messages/:contact/sealed/:id/attachment",auth,noStore,limiter(30,60000,req=>req.user.id),(req,res)=>{
    const me=req.user.id, peer=getUser(req.params.contact);
    const file=peer && canSendMessage(me,peer) && visibleFile.get({me,peer:peer.id,message:req.params.id,now:now()});
    if (!file) return res.status(404).json({error:"Anexo indisponível."});
    res.json(file);
  });
  const used = db.prepare("SELECT count(*) AS files,coalesce(sum(bytes),0) AS bytes FROM chat_sealed_files WHERE owner_id=?");
  const prior = db.prepare(`SELECT s.message_id,s.ciphertext,m.receiver_id,m.expires_at,f.armored FROM chat_sealed s
    JOIN messages m ON m.id=s.message_id LEFT JOIN chat_sealed_files f ON f.message_id=s.message_id
    WHERE s.owner_id=? AND s.nonce=?`);
  const submit = db.transaction((from,to,nonce,ciphertext,attachment,expiresAt) => {
    const previous = prior.get(from,nonce);
    if (previous) return previous.receiver_id===to && previous.ciphertext===ciphertext &&
      previous.expires_at===expiresAt && previous.armored===attachment ? {id:previous.message_id} : null;
    if (attachment) {
      const current=used.get(from);
      if (current.files>=100 || current.bytes+attachment.length>quota)
        throw invalid("Cota de anexos protegidos atingida. Remova anexos antigos para todos.");
    }
    const message = {id:id(),sender_id:from,receiver_id:to,text:"",created_at:now(),read_at:null};
    saveMessage(message,null,null);
    if (expiresAt) {
      message.expires_at=expiresAt;
      db.prepare("UPDATE messages SET expires_at=? WHERE id=?").run(expiresAt,message.id);
    }
    db.prepare("INSERT INTO chat_sealed(message_id,owner_id,nonce,ciphertext) VALUES (?,?,?,?)")
      .run(message.id,from,nonce,ciphertext);
    if (attachment) db.prepare("INSERT INTO chat_sealed_files(message_id,owner_id,armored,bytes) VALUES (?,?,?,?)")
      .run(message.id,from,attachment,attachment.length);
    return {id:message.id,message};
  });
  app.post("/api/messages/:contact/sealed",auth,noStore,(req,res) => {
    const me=req.user.id, other=getUser(req.params.contact);
    if (!other || !canSendMessage(me,other)) return denied(res);
    if (!key.get(me) || !key.get(other.id)) throw invalid("As duas contas precisam de chaves.");
    const ciphertext = text(req.body?.ciphertext,"Mensagem protegida",32768,{required:true});
    const nonce = req.body?.nonce;
    if (typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce) || !messagePattern.test(ciphertext))
      throw invalid("Envelope de mensagem inválido.");
    const attachment = req.body?.attachment ?? null;
    if (attachment!==null && (typeof attachment!=="string" || attachment.length>maxAttachment || !messagePattern.test(attachment)))
      throw invalid("Envelope de anexo inválido ou muito grande.");
    // An absolute deadline is also covered by the signature on the client.
    // Retries must never extend the life of a message or its attachment.
    const expiresAt = req.body.expiresAt ?? null;
    if (expiresAt !== null) {
      const deadline = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
      const remaining = deadline - Date.now();
      if (!Number.isFinite(deadline) || new Date(deadline).toISOString() !== expiresAt ||
          remaining <= 0 || remaining > 86400000)
        throw invalid("Prazo inválido ou expirado. Confira a hora do aparelho e selecione o prazo novamente.");
    }
    const sent = submit.immediate(me,other.id,nonce,ciphertext,attachment,expiresAt);
    if (!sent) return res.status(409).json({error:"Esta identificação já foi usada."});
    if (sent.message) notify(sent.message);
    res.status(sent.message ? 201 : 200).json({id:sent.id});
  });
  return {
    read: (key) => envelope.get(key),
    clear: (key) => {
      db.prepare("DELETE FROM chat_sealed_files WHERE message_id=?").run(key);
      db.prepare("UPDATE chat_sealed SET ciphertext=NULL WHERE message_id=?").run(key);
    },
  };
}
