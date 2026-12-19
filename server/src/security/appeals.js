import bcrypt from "bcryptjs";
import {randomUUID} from "node:crypto";
import {limiter} from "./transport.js";
import {protectCases} from "./case-fields.js";

export function installAppeals(app,{db,vault,auth,otp,byEmail,getUser,restriction,invalid}) {
  const fields=protectCases(db,vault,"appeals");
  const latest=db.prepare("SELECT * FROM appeals WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1");
  function status(userId) {
    const row=latest.get(userId);
    if (!row) return null;
    // Older decisions were private notes. Share only text explicitly marked for the appellant.
    const {shareDecision,decision}=fields.open(row);
    return {createdAt:row.created_at,reviewedAt:row.reviewed_at,decision:shareDecision===true ? decision : null};
  }
  const limit=limiter(8,300000,req=>String(req.body?.email||"").trim().toLowerCase().slice(0,254));
  async function restricted(req,res,next) {
    res.set("Cache-Control","private, no-store");
    const user=byEmail(req);
    const {password,otp:code}=req.body||{};
    const deny=()=>res.status(403).json({error:"Conta ou credenciais inválidas."});
    if (!user || !restriction(user) || typeof password!=="string" || Buffer.byteLength(password)>72 ||
        !await bcrypt.compare(password,user.password_hash)) return deny();
    const current=getUser(user.id);
    if (!current || current.password_hash!==user.password_hash || !restriction(current) ||
        (process.env.NODE_ENV==="production" && ["u1","u2"].includes(user.id)) || !otp(user.id,code)) return deny();
    req.appellant=user.id;
    next();
  }
  app.post("/api/auth/appeal/status",limit,restricted,(req,res)=>res.json({appeal:status(req.appellant)}));
  app.post("/api/auth/appeal",limit,restricted,(req,res)=>{
    const message=req.body.message;
    if (typeof message!=="string" || !message.trim() || message.length>1500)
      throw invalid("Explique o recurso em até 1500 caracteres.");
    const row={id:randomUUID(),user_id:req.appellant};
    const sealed=fields.seal(row,{message:message.trim(),decision:null});
    if (!db.prepare("INSERT OR IGNORE INTO appeals(id,user_id,message,created_at,sealed) VALUES(?,?,'',?,?)")
      .run(row.id,row.user_id,Date.now(),sealed).changes) throw invalid("Já existe um recurso aberto.");
    res.sendStatus(204);
  });
  function dev(req,res,next) {
    res.set("Cache-Control","private, no-store");
    if (req.account.account_role!=="dev") return res.sendStatus(403);
    next();
  }
  app.get("/api/appeals",auth,dev,(req,res)=>{
    const rows=db.prepare(`SELECT a.*,u.username FROM appeals a JOIN users u ON u.id=a.user_id
      WHERE a.user_id<>? ORDER BY a.reviewed_at IS NOT NULL, a.created_at DESC LIMIT 100`).all(req.user.id);
    res.json(rows.map(({sealed,...row})=>({...row,...fields.open({...row,sealed})})));
  });
  const review=db.transaction((id,actor,decision,shareDecision)=>{
    const row=db.prepare("SELECT * FROM appeals WHERE id=? AND user_id<>? AND reviewed_at IS NULL").get(id,actor);
    if (!row) return false;
    const at=Date.now();
    const sealed=fields.seal(row,{...fields.open(row),decision,shareDecision});
    db.prepare("UPDATE appeals SET reviewed_at=?,reviewer=?,sealed=? WHERE id=?").run(at,actor,sealed,id);
    db.prepare("INSERT INTO moderation_log(id,actor_id,target_id,action,reason,created_at) VALUES (?,?,?,?,?,?)")
      .run(randomUUID(),actor,row.user_id,"review-appeal","Decisão registrada no recurso "+id,new Date(at).toISOString());
    return true;
  });
  app.patch("/api/appeals/:id",auth,dev,(req,res)=>{
    const decision=req.body?.decision;
    if (typeof decision!=="string" || !decision.trim() || decision.length>500)
      throw invalid("Registre a decisão em até 500 caracteres.");
    res.sendStatus(review.immediate(req.params.id,req.user.id,decision.trim(),req.body.shareDecision===true) ? 204 : 404);
  });
  return status;
}
