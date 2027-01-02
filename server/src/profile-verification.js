import { createHash, createPublicKey, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { limiter } from "./security/transport.js";

function verifier() {
  const { IDENTITY_PROVIDER, IDENTITY_PUBLIC_KEY } = process.env;
  if (!IDENTITY_PROVIDER || !IDENTITY_PUBLIC_KEY) return null;
  try {
    const url = new URL(IDENTITY_PROVIDER);
    const key = createPublicKey(IDENTITY_PUBLIC_KEY.replaceAll("\\n", "\n"));
    if (url.protocol === "https:" && !url.username && !url.password &&
        key.asymmetricKeyType === "rsa" && key.asymmetricKeyDetails.modulusLength >= 2048)
      return { url, key, scope:createHash("sha256").update(url.origin)
        .update(key.export({format:"der",type:"spki"})).digest("hex") };
  } catch { /* Treat a bad key or an invalid URL as unavailable. */ }
  return null;
}

// A signed result attests to a specific name on one account. No ID photos, claim
// documents or provider responses are retained. Renaming clears both states.
export function installVerification(app,{ db, auth, invalid, protectMinor }) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS reset_profile_proof AFTER UPDATE OF name ON users
    WHEN NEW.name <> OLD.name BEGIN DELETE FROM profile_proofs WHERE user_id=NEW.id; END;`);
  const verifierConfig = verifier();
  const path = "/api/me/identity-proof";
  const get = db.prepare("SELECT * FROM profile_proofs WHERE user_id=?");
  const consume = db.prepare(`UPDATE profile_proofs SET verified_until=?,verified_scope=challenge_scope,
      nonce=NULL,expires=NULL,challenge_scope=NULL,age_consent=0
    WHERE user_id=? AND nonce=? AND expires>? AND challenge_scope=?
      AND EXISTS (SELECT 1 FROM users WHERE id=profile_proofs.user_id AND name=?)`);
  const verify = db.transaction((user,state,claims,time)=>{
    if (!consume.run(time+90*86400000,user,state.nonce,time,verifierConfig.scope,claims.name).changes)
      throw invalid("Comprovante inválido ou expirado.");
    // A positive assertion can only tighten protection. Never lift a declaration.
    return claims.under_18 === true ? protectMinor(user) : null;
  });
  app.use(path,(_req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
  const limit = limiter(8,60000,req => req.user.id);
  app.post(path,auth,limit,(req,res) => {
    if (!verifierConfig) return res.status(503).json({ error:"Verificador de identidade indisponível." });
    if (req.body?.consent !== true) throw invalid("Confirme o compartilhamento antes de prosseguir.");
    const age = req.body.ageConsent === true;
    const nonce = randomBytes(32).toString("base64url");
    db.prepare(`INSERT INTO profile_proofs(user_id,nonce,expires,challenge_scope,age_consent) VALUES (?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET nonce=excluded.nonce,expires=excluded.expires,
        challenge_scope=excluded.challenge_scope,age_consent=excluded.age_consent`)
      .run(req.user.id,nonce,Date.now()+600000,verifierConfig.scope,+age);
    const url = new URL(verifierConfig.url);
    url.searchParams.set("nonce",nonce);
    url.searchParams.delete("age_band");
    if (age) url.searchParams.set("age_band","under_18");
    res.json({ url: url.href });
  });
  app.put(path,auth,limit,(req,res) => {
    if (!verifierConfig) return res.status(503).json({ error:"Verificador de identidade indisponível." });
    const proof = req.body?.proof;
    const state = get.get(req.user.id);
    if (!state?.nonce || state.challenge_scope!==verifierConfig.scope || typeof proof !== "string" || proof.length > 4096)
      throw invalid("Inicie a verificação e cole o comprovante.");
    let claims;
    try {
      claims = jwt.verify(proof,verifierConfig.key,{
        algorithms: ["RS256"], issuer: verifierConfig.url.origin,
        audience: "datatree-profile", maxAge: "10m", nonce: state.nonce,
      });
    } catch { throw invalid("Comprovante inválido ou expirado."); }
    const time = Date.now();
    if (state.age_consent ? typeof claims.under_18 !== "boolean" : claims.under_18 !== undefined)
      throw invalid("O comprovante não corresponde ao consentimento de faixa etária.");
    if (claims.identity_verified !== true || claims.name !== req.account.name ||
        !Number.isInteger(claims.iat) || claims.iat*1000 > time || !Number.isInteger(claims.exp) ||
        claims.exp<=claims.iat || claims.exp-claims.iat>600)
      throw invalid("Comprovante expirado ou incompatível com o nome do perfil.");
    const location=verify.immediate(req.user.id,state,claims,time);
    res.json({ verified:true, ...(location && { protectedLocation:location }) });
  });
  app.delete(path,auth,(req,res) => {
    db.prepare("DELETE FROM profile_proofs WHERE user_id=?").run(req.user.id);
    res.json({ verified: false });
  });
  return id => {
    const row = verifierConfig && get.get(id);
    return Boolean(row && row.verified_scope===verifierConfig.scope && row.verified_until>Date.now());
  };
}
