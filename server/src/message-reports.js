import { protectCases } from "./security/case-fields.js";
import { permissions, canModerate } from "./moderation.js";

export function installMessageReports(app,{db,bodies,vault,auth,invalid,text,id,now,getUser},redact) {
  db.exec(`CREATE TABLE IF NOT EXISTS chat_reports (
    id TEXT PRIMARY KEY, message_id TEXT UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
    details TEXT NOT NULL, excerpt TEXT, created_at TEXT NOT NULL, reviewed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_chat_reports_open ON chat_reports(created_at) WHERE reviewed_at IS NULL`);
  const fields=protectCases(db,vault,"chat_reports");
  const privateRoute=(_req,res,next) => { res.set("Cache-Control","private, no-store"); next(); };
  const missing=(res) => res.status(404).json({error:"Mensagem indisponível."});
  const moderator=(req,res,next) => permissions(req.account).moderatePosts ? next()
    : res.status(403).json({error:"Somente a moderação pode revisar denúncias."});
  app.post("/api/messages/item/:id/report",auth,privateRoute,(req,res) => {
    const me=req.user.id;
    const row = db.prepare(`SELECT * FROM messages m WHERE m.id=? AND m.receiver_id=? AND m.sender_id<>?
      AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>?)
      AND NOT EXISTS(SELECT 1 FROM chat_marks k WHERE k.message_id=m.id AND k.owner_id=? AND k.hidden=1)`)
      .get(req.params.id,me,me,now(),me);
    if (!row) return missing(res);
    const details=text(req.body?.details,"Motivo",500,{required:true});
    if (typeof req.body.includeText!=="boolean") throw invalid("Escolha se deseja enviar o texto.");
    if (db.prepare("SELECT 1 FROM chat_reports WHERE message_id=?").get(row.id)) return res.sendStatus(204);
    const count = db.prepare(`SELECT COUNT(*) AS n FROM chat_reports r JOIN messages m ON m.id=r.message_id
      WHERE m.receiver_id=? AND r.created_at>?`).get(me,new Date(Date.now()-86400000).toISOString());
    if (count.n>=12) return res.status(429).json({error:"Limite diário de denúncias atingido."});
    const excerpt=req.body.includeText && !row.expires_at && row.body_sealed ? bodies.open(row).slice(0,500) : null;
    const report={id:id(),message_id:row.id};
    db.prepare("INSERT INTO chat_reports(id,message_id,details,created_at,sealed) VALUES (?,?,'',?,?)")
      .run(report.id,row.id,now(),fields.seal(report,{details,excerpt}));
    res.sendStatus(204);
  });
  app.get("/api/moderation/chat-reports",auth,privateRoute,moderator,(req,res) => {
    res.json(db.prepare(`SELECT r.id,r.sealed,r.message_id,r.created_at,u.username
      FROM chat_reports r JOIN messages m ON m.id=r.message_id JOIN users u ON u.id=m.sender_id
      WHERE r.reviewed_at IS NULL AND u.id<>? AND m.receiver_id<>?
      AND (u.account_role='usuario' OR (u.account_role='staff' AND ?='dev'))
      ORDER BY r.created_at LIMIT 50`).all(req.user.id,req.user.id,req.account.account_role)
      .map(row=>({id:row.id,created_at:row.created_at,username:row.username,...fields.open(row)})));
  });
  app.post("/api/moderation/chat-reports/:id",auth,privateRoute,moderator,(req,res) => {
    const row=db.prepare(`SELECT m.* FROM chat_reports r JOIN messages m ON m.id=r.message_id
      WHERE r.id=? AND r.reviewed_at IS NULL`).get(req.params.id);
    if (!row || row.receiver_id===req.user.id || !canModerate(req.account,getUser(row.sender_id))) return missing(res);
    const reason=text(req.body?.reason,"Motivo da revisão",1000,{required:true});
    const action=req.body.action;
    if (!["close","remove"].includes(action)) throw invalid("Ação inválida.");
    const done=db.transaction(() => {
      if (!db.prepare(`UPDATE chat_reports SET reviewed_at=?,sealed=NULL,excerpt=NULL,details=''
        WHERE id=? AND reviewed_at IS NULL`).run(now(),req.params.id).changes) return false;
      if (action==="remove" && !row.deleted_at) redact(row);
      db.prepare(`INSERT INTO moderation_log(id,actor_id,target_id,action,reason,created_at)
        VALUES (?,?,?,?,?,?)`).run(id(),req.user.id,row.sender_id,action+"-chat-report",reason,now());
      return true;
    }).immediate();
    return done ? res.sendStatus(204) : missing(res);
  });
}
