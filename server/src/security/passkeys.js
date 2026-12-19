import {randomUUID} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';

export function installPasskeys(app,{db,auth,strict,confirm,login,getUser,invalid,valid,log}) {
  const {hostname:rpID,origin}=new URL(process.env.WEBAUTHN_ORIGIN);
  if (!origin.startsWith('https://') && rpID!=='localhost') throw Error('WebAuthn requer HTTPS');
  const pending=new Map();
  function start(res,options,owner) {
    for (const [key,row] of pending) if (row.until<Date.now()) pending.delete(key);
    if (pending.size>=1000) return res.sendStatus(429);
    const key=randomUUID();
    pending.set(key,{owner,challenge:options.challenge,until:Date.now()+120000});
    res.json({options,key});
  }
  function consume(req,owner) {
    const key=req.body?.key,row=pending.get(key);
    pending.delete(key);
    if (!row||row.owner!==owner||row.until<Date.now()) throw invalid('Desafio expirado.');
    return {expectedChallenge:row.challenge,expectedOrigin:origin,expectedRPID:rpID,response:req.body.response,requireUserVerification:true};
  }
  const bad=()=>{throw invalid('Chave de acesso inválida.');};
  const base='/api/me/security/passkey';
  app.post(base+'/options',auth,strict,confirm,async(req,res)=>{
    const keys=db.prepare('SELECT id FROM passkeys WHERE user_id=?').all(req.user.id);
    if (keys.length>=8) throw invalid('Remova uma chave para continuar.');
    start(res,await generateRegistrationOptions({rpName:'DataTree',rpID,userName:req.account.username,
      userID:Buffer.from(req.user.id),excludeCredentials:keys,authenticatorSelection:{residentKey:'required',userVerification:'required'}}),req.user.jti);
  });
  app.post(base,auth,async(req,res)=>{
    const result=await verifyRegistrationResponse(consume(req,req.user.jti)).catch(bad);
    if (!result.verified||!valid(req.user)) return bad();
    const {id,publicKey,counter}=result.registrationInfo.credential;
    if (!db.prepare('INSERT OR IGNORE INTO passkeys VALUES(?,?,?,?,?)').run(id,req.user.id,publicKey,counter,Date.now()).changes) return bad();
    log(req,req.user.id,'Chave de acesso criada');
    res.sendStatus(204);
  });
  app.delete(base+'/:id',auth,strict,confirm,(req,res)=>{
    db.prepare('DELETE FROM passkeys WHERE id=? AND user_id=?').run(req.params.id,req.user.id);
    log(req,req.user.id,'Chave de acesso removida');
    res.sendStatus(204);
  });
  app.post('/api/auth/passkey/options',async(_req,res)=>start(res,await generateAuthenticationOptions({rpID,userVerification:'required'}),null));
  app.post('/api/auth/passkey',async(req,res)=>{
    const options=consume(req,null);
    if (typeof options.response?.id!=='string') return bad();
    const key=db.prepare('SELECT * FROM passkeys WHERE id=?').get(options.response.id);
    if (!key) return bad();
    const result=await verifyAuthenticationResponse({...options,credential:{id:key.id,publicKey:key.public_key,counter:key.counter}}).catch(bad);
    if (!result.verified||!db.prepare('UPDATE passkeys SET counter=? WHERE id=? AND counter=?')
      .run(result.authenticationInfo.newCounter,key.id,key.counter).changes) return bad();
    login(req,res,getUser(key.user_id));
  });
}
