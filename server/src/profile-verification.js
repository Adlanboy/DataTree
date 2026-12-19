import { createPublicKey, randomBytes } from "node:crypto";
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
      return { url, key };
  } catch { /* Treat a bad key or an invalid URL as unavailable. */ }
  return null;
}

// A signed result attests to a specific name on one account. No ID photos, claim
// documents or provider responses are retained. Renaming clears both states.
export function installVerification(app,{ db, auth, invalid }) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_proofs(
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    nonce TEXT, expires INTEGER, verified_until INTEGER
  );
  CREATE TRIGGER IF NOT EXISTS reset_profile_proof AFTER UPDATE OF name ON users
    WHEN NEW.name <> OLD.name BEGIN DELETE FROM profile_proofs WHERE user_id=NEW.id; END;`);
  const verifierConfig = verifier();
  const path = "/api/me/identity-proof";
  const get = db.prepare("SELECT * FROM profile_proofs WHERE user_id=?");
  const consume = db.prepare(`UPDATE profile_proofs SET verified_until=?,nonce=NULL,expires=NULL
    WHERE user_id=? AND nonce=? AND expires>?`);
  const limit = limiter(8,60000,req => req.user.id);
  app.post(path,auth,limit,(req,res) => {
    if (!verifierConfig) return res.status(503).json({ error:"Verificador de identidade indisponível." });
    if (req.body?.consent !== true) throw invalid("Confirme o compartilhamento antes de prosseguir.");
    const nonce = randomBytes(32).toString("base64url");
    db.prepare(`INSERT INTO profile_proofs(user_id,nonce,expires) VALUES (?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET nonce=excluded.nonce,expires=excluded.expires`)
      .run(req.user.id,nonce,Date.now()+600000);
    const url = new URL(verifierConfig.url);
    url.searchParams.set("nonce",nonce);
    res.json({ url: url.href });
  });
  app.put(path,auth,limit,(req,res) => {
    if (!verifierConfig) return res.status(503).json({ error:"Verificador de identidade indisponível." });
    const proof = req.body?.proof;
    const state = get.get(req.user.id);
    if (!state?.nonce || typeof proof !== "string" || proof.length > 4096)
      throw invalid("Inicie a verificação e cole o comprovante.");
    let claims;
    try {
      claims = jwt.verify(proof,verifierConfig.key,{
        algorithms: ["RS256"], issuer: verifierConfig.url.origin,
        audience: "datatree-profile", maxAge: "10m", nonce: state.nonce,
      });
    } catch { throw invalid("Comprovante inválido ou expirado."); }
    const time = Date.now();
    const until = time + 90*86400000;
    if (claims.identity_verified !== true || claims.name !== req.account.name ||
        !Number.isInteger(claims.iat) || claims.iat*1000 > time || !Number.isInteger(claims.exp) ||
        !consume.run(until,req.user.id,state.nonce,time).changes)
      throw invalid("Comprovante expirado ou incompatível com o nome do perfil.");
    res.json({ verified: true });
  });
  app.delete(path,auth,(req,res) => {
    db.prepare("DELETE FROM profile_proofs WHERE user_id=?").run(req.user.id);
    res.json({ verified: false });
  });
  return id => Boolean(get.get(id)?.verified_until > Date.now());
}
