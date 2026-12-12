const keyPattern = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\r?\n[\r\na-zA-Z0-9+/=]+-----END PGP PUBLIC KEY BLOCK-----$/;
const messagePattern = /^-----BEGIN PGP MESSAGE-----\r?\n[\r\na-zA-Z0-9+/=]+-----END PGP MESSAGE-----$/;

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
  app.get("/api/messages/:contact/keys",auth,noStore,(req,res) => {
    const me=req.user.id, other=getUser(req.params.contact);
    if (!other || !canSendMessage(me,other)) return denied(res);
    res.json({mine:key.get(me)?.armored || null,theirs:key.get(other.id)?.armored || null});
  });
  const submit = db.transaction((from,to,nonce,ciphertext) => {
    const previous = db.prepare("SELECT message_id,ciphertext FROM chat_sealed WHERE owner_id=? AND nonce=?").get(from,nonce);
    if (previous) return previous.ciphertext === ciphertext ? {id:previous.message_id} : null;
    const message = {id:id(),sender_id:from,receiver_id:to,text:"",created_at:now(),read_at:null};
    saveMessage(message,null,null);
    db.prepare("INSERT INTO chat_sealed(message_id,owner_id,nonce,ciphertext) VALUES (?,?,?,?)")
      .run(message.id,from,nonce,ciphertext);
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
    const sent = submit.immediate(me,other.id,nonce,ciphertext);
    if (!sent) return res.status(409).json({error:"Esta identificação já foi usada."});
    if (sent.message) notify(sent.message);
    res.status(sent.message ? 201 : 200).json({id:sent.id});
  });
  return {
    read: (key) => envelope.get(key),
    clear: (key) => db.prepare("UPDATE chat_sealed SET ciphertext=NULL WHERE message_id=?").run(key),
  };
}
