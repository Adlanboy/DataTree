import { protectDevices } from "./devices.js";
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import { installPasskeys } from './passkeys.js';
import { limiter } from './transport.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const agent = req => (req.get('user-agent') || 'Dispositivo desconhecido').slice(0,160);
const week = 604800000;

export function installAccounts(app,{db,auth,secret,vault,getUser,restriction,invalid,respond}) {
  const devices=protectDevices(db,vault);
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const mailer = process.env.SMTP_URL?.startsWith('smtps://') && process.env.MAIL_FROM
    ? nodemailer.createTransport(process.env.SMTP_URL,{disableFileAccess:true,disableUrlAccess:true}) : null;
  const send = (user,subject,text) => mailer.sendMail({from:process.env.MAIL_FROM,to:{address:user.email},subject,text});
  const ensure = db.prepare('INSERT OR IGNORE INTO account_security(user_id) VALUES (?)');
  const security = id => db.prepare('SELECT * FROM account_security WHERE user_id=?').get(id) || {};
  const log = (req,id,event) => {
    const at=Date.now();
    db.prepare('INSERT INTO security_events(user_id,action,device,at,device_protected) VALUES(?,?,?,?,1)')
      .run(id,event,devices.event(id,event,at,agent(req)),at);
    db.prepare('DELETE FROM security_events WHERE user_id=? AND at<?').run(id,Date.now()-90*86400000);
  };
  const addSession = db.prepare('INSERT OR IGNORE INTO sessions(id,user_id,device,created_at,expires_at,revoked_at,last_seen,device_protected) VALUES(?,?,?,?,?,NULL,?,1)');
  const active = db.prepare('SELECT last_seen FROM sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?');
  const valid = claims => {
    const row = active.get(claims.jti,claims.id,Date.now());
    if (row && Date.now()-row.last_seen > 60000)
      db.prepare('UPDATE sessions SET last_seen=? WHERE id=?').run(Date.now(),claims.jti);
    return !!row;
  };
  const upgradeTime = db.prepare('SELECT applied FROM schema_migrations WHERE version=1').get().applied;
  function check(token,device) {
    const claims = jwt.verify(token,secret,{algorithms:['HS256'],maxAge:'7d'});
    if (typeof claims.id !== 'string' || !Number.isInteger(claims.iat)) throw Error('Invalid user');
    const account = getUser(claims.id);
    if (!account || (process.env.NODE_ENV==='production' && ['u1','u2'].includes(account.id))) throw Error('Invalid user');
    if (!claims.jti) {
      if (claims.iat*1000 > upgradeTime || security(account.id).reject_legacy) throw Error('Old session');
      claims.jti = digest(token);
      claims.exp ??= claims.iat + 604800;
      addSession.run(claims.jti,account.id,devices.session(account.id,claims.jti,device),claims.iat*1000,claims.exp*1000,Date.now());
    }
    if (!valid(claims)) throw Error('Expired');
    return {claims,account};
  }
  function issue(user,req) {
    ensure.run(user.id);
    const jti = randomUUID(), time = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(time);
    addSession.run(jti,user.id,devices.session(user.id,jti,agent(req)),time,time+week,time);
    log(req,user.id,'Novo acesso');
    if (mailer && security(user.id).verified_at)
      send(user,'Novo acesso ao DataTree','Houve um novo acesso. Confira os dispositivos em Configurações e encerre sessões desconhecidas.').catch(()=>console.warn('Falha ao entregar alerta de acesso.'));
    return jwt.sign({id:user.id,username:user.username,jti},secret,{expiresIn:'7d'});
  }
  function revokeOthers(id,keep='') {
    ensure.run(id);
    db.prepare('UPDATE account_security SET reject_legacy=1 WHERE user_id=?').run(id);
    db.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL').run(Date.now(),id,keep);
  }
  function otp(id,token) {
    const row = security(id);
    if (!row.totp) return true;
    if (typeof token!=='string'||!/^\d{6}$/.test(token)) return false;
    const totp = new TOTP({secret:vault.open(row.totp,'otp:'+id)});
    const timestamp=Date.now();
    const delta=totp.validate({token,timestamp,window:1});
    if (delta===null) return false;
    const counter=Math.floor(timestamp/30000)+delta;
    return !!db.prepare('UPDATE account_security SET last_otp=? WHERE user_id=? AND (last_otp IS NULL OR last_otp<?)').run(counter,id,counter).changes;
  }
  function login(req,res,user) {
    const current = user && getUser(user.id);
    if (!current || user.password_hash!==current.password_hash || (process.env.NODE_ENV==='production' && ['u1','u2'].includes(user.id)))
      return res.status(401).json({error:'Credenciais inválidas.'});
    const penalty=restriction(current);
    if (penalty) return res.status(403).json(penalty);
    if (!otp(user.id,req.body?.otp))
      return res.status(401).json({code:'OTP_REQUIRED',error:'Informe um código atual do autenticador.'});
    respond(res,current,issue(current,req));
  }
  async function confirm(req,res,next) {
    const {password,otp:code}=req.body||{};
    if (typeof password!=='string'||Buffer.byteLength(password)>72||!await bcrypt.compare(password,req.account.password_hash)||
        !valid(req.user)||!otp(req.user.id,code))
      return res.status(403).json({error:'Confirme a senha e, se ativo, o código do autenticador.'});
    next();
  }
  const strict = limiter(8,300000,req=>req.user.id);
  const prefix='/api/me/security';
  app.get('/api/auth/methods',(_req,res)=>res.json({email:!!mailer,google:clientId||null,passkeys:!!process.env.WEBAUTHN_ORIGIN}));
  app.get(prefix,auth,(req,res)=>{
    const id = req.user.id, data=security(id);
    res.json({
      verified:!!data.verified_at,email:!!mailer,totp:!!data.totp,google:clientId||null,linked:!!data.google_id,
      passkeys:process.env.WEBAUTHN_ORIGIN ? db.prepare('SELECT id,created_at FROM passkeys WHERE user_id=?').all(id) : null,
      sessions:db.prepare('SELECT id,device,created_at,last_seen FROM sessions WHERE user_id=? AND expires_at>? AND revoked_at IS NULL ORDER BY last_seen DESC').all(id,Date.now()).map(row=>({...row,device:devices.openSession(id,row),current:row.id===req.user.jti})),
      events:db.prepare('SELECT action,device,at FROM security_events WHERE user_id=? ORDER BY at DESC LIMIT 50').all(id).map(row=>({...row,device:devices.openEvent(id,row)}))
    });
  });
  app.delete(prefix+'/sessions/:id',auth,(req,res)=>{
    const target=req.params.id;
    if (target==='others') revokeOthers(req.user.id,req.user.jti);
    else if (!db.prepare('UPDATE sessions SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL')
      .run(Date.now(),target==='current'?req.user.jti:target,req.user.id).changes) return res.sendStatus(404);
    log(req,req.user.id,'Sessão encerrada');
    res.sendStatus(204);
  });
  app.post(prefix+'/otp/start',auth,strict,confirm,(req,res)=>{
    const id=req.user.id;
    if (security(id).totp) throw invalid('Desative o segundo fator antes de trocar.');
    const secret=new Secret({size:20});
    ensure.run(id);
    db.prepare('UPDATE account_security SET pending=?,pending_until=? WHERE user_id=?')
      .run(vault.seal(secret.base32,'otp:'+id),Date.now()+300000,id);
    res.json({uri:new TOTP({issuer:'DataTree',label:req.account.username,secret}).toString(),key:secret.base32});
  });
  app.post(prefix+'/otp/enable',auth,strict,(req,res)=>{
    const id=req.user.id, row=security(id), token=req.body?.otp;
    const timestamp=Date.now();
    if (!row.pending||row.pending_until<timestamp||typeof token!=='string'||!/^\d{6}$/.test(token)||
        new TOTP({secret:vault.open(row.pending,'otp:'+id)}).validate({token,timestamp})!==0) throw invalid('Código inválido ou preparação expirada.');
    db.prepare('UPDATE account_security SET totp=pending,pending=NULL,last_otp=? WHERE user_id=?').run(Math.floor(timestamp/30000),id);
    revokeOthers(id,req.user.jti);
    log(req,id,'Segundo fator ativado');
    res.sendStatus(204);
  });
  app.post(prefix+'/otp/disable',auth,strict,confirm,(req,res)=>{
    db.prepare('UPDATE account_security SET totp=NULL,pending=NULL,last_otp=NULL WHERE user_id=?').run(req.user.id);
    log(req,req.user.id,'Segundo fator desativado');
    res.sendStatus(204);
  });
  function issueCode(user,purpose) {
    const code=randomBytes(20).toString('base64url');
    db.prepare('INSERT OR REPLACE INTO email_codes VALUES(?,?,?,?)').run(user.id,purpose,digest(code),Date.now()+900000);
    return send(user,purpose==='reset'?'Recuperar acesso':'Confirmar email no DataTree',
      'Seu código expira em 15 minutos. Cole-o apenas no DataTree.\n\n'+code);
  }
  function consume(id,purpose,code) {
    return typeof code==='string' && !!db.prepare('DELETE FROM email_codes WHERE user_id=? AND purpose=? AND hash=? AND expires>?').run(id,purpose,digest(code),Date.now()).changes;
  }
  const unavailable = res=>res.status(503).json({error:'Entrega de email indisponível.'});
  app.post(prefix+'/verify',auth,strict,async(req,res)=>{
    if (!mailer) return unavailable(res);
    if (!req.body?.code) {
      try { await issueCode(req.account,'verify'); } catch { return unavailable(res); }
    } else {
      if (!consume(req.user.id,'verify',req.body.code)) throw invalid('Código inválido ou expirado.');
      ensure.run(req.user.id);
      db.prepare('UPDATE account_security SET verified_at=? WHERE user_id=?').run(Date.now(),req.user.id);
      log(req,req.user.id,'Email confirmado');
    }
    res.sendStatus(204);
  });
  const byEmail=req=>db.prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(String(req.body?.email||'').trim());
  app.post('/api/auth/recover',limiter(3,900000,req=>String(req.body?.email||'').trim().toLowerCase().slice(0,254)),(req,res)=>{
    if (!mailer) return unavailable(res);
    const user=byEmail(req);
    if (user && security(user.id).verified_at) issueCode(user,'reset').catch(()=>console.warn('Falha de recuperação por email.'));
    res.sendStatus(204);
  });
  app.post('/api/auth/reset',async(req,res)=>{
    const {password,code,otp:token}=req.body||{};
    const user=byEmail(req);
    if (!mailer) return unavailable(res);
    if (typeof password!=='string'||password.length<10||Buffer.byteLength(password)>72) throw invalid('Use de 10 caracteres a 72 bytes.');
    if (!user||!consume(user.id,'reset',code)||!otp(user.id,token)) throw invalid('Código inválido. Solicite outro.');
    const hash=await bcrypt.hash(password,12);
    db.transaction(()=>{
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash,user.id);
      revokeOthers(user.id);
      db.prepare('DELETE FROM email_codes WHERE user_id=?').run(user.id);
      log(req,user.id,'Senha recuperada');
    })();
    res.sendStatus(204);
  });
  if (clientId) {
    const google=new OAuth2Client(clientId);
    async function googleId(req) {
      try {
        const ticket=await google.verifyIdToken({idToken:req.body?.credential,audience:clientId});
        const info=ticket.getPayload();
        if (info?.email_verified && info.sub) return info.sub;
      } catch {}
      throw invalid('Credencial Google inválida.');
    }
    app.post(prefix+'/google',auth,strict,confirm,async(req,res)=>{
      const sub=req.body?.unlink ? null : await googleId(req);
      ensure.run(req.user.id);
      if (!valid(req.user)||!db.prepare('UPDATE OR IGNORE account_security SET google_id=? WHERE user_id=?').run(sub,req.user.id).changes)
        throw invalid('Não foi possível alterar o vínculo.');
      log(req,req.user.id,sub?'Google vinculado':'Google removido');
      res.sendStatus(204);
    });
    app.post('/api/auth/google',async(req,res)=>{
      const account=db.prepare('SELECT user_id FROM account_security WHERE google_id=?').get(await googleId(req));
      login(req,res,account && getUser(account.user_id));
    });
  }
  if (process.env.WEBAUTHN_ORIGIN) installPasskeys(app,{db,auth,strict,confirm,login,getUser,invalid,valid,log});
  app.post('/api/auth/appeal',async(req,res)=>{
    const user=byEmail(req);
    const {password,message,otp:code}=req.body||{};
    if (!user||!restriction(user)||typeof password!=='string'||Buffer.byteLength(password)>72||!await bcrypt.compare(password,user.password_hash)||!otp(user.id,code))
      return res.status(403).json({error:'Conta ou credenciais inválidas.'});
    if (typeof message!=='string'||!message.trim()||message.length>1500) throw invalid('Explique o recurso em até 1500 caracteres.');
    if (!db.prepare('INSERT OR IGNORE INTO appeals(id,user_id,message,created_at) VALUES(?,?,?,?)').run(randomUUID(),user.id,message.trim(),Date.now()).changes)
      throw invalid('Já existe um recurso aberto.');
    res.sendStatus(204);
  });
  const dev=(req,res,next)=>req.account.account_role==='dev'?next():res.sendStatus(403);
  app.get('/api/appeals',auth,dev,(_req,res)=>res.json(db.prepare('SELECT a.*,u.username FROM appeals a JOIN users u ON u.id=a.user_id ORDER BY created_at DESC LIMIT 100').all()));
  app.patch('/api/appeals/:id',auth,dev,(req,res)=>{
    const decision=req.body?.decision;
    if (typeof decision!=='string'||!decision.trim()||decision.length>500) throw invalid('Registre a decisão em até 500 caracteres.');
    if (!db.prepare('UPDATE appeals SET reviewed_at=?,reviewer=?,decision=? WHERE id=? AND user_id<>? AND reviewed_at IS NULL')
      .run(Date.now(),req.user.id,decision.trim(),req.params.id,req.user.id).changes) return res.sendStatus(404);
    res.sendStatus(204);
  });
  return {issue,check,valid,login,confirm,strict};
}
