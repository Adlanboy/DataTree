import { parseArgs } from "node:util";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./server.js";

// Local administrative command. No HTTP endpoint can create or promote a dev.
try {
  const { values } = parseArgs({ options: {
    email: { type: "string" }, username: { type: "string", default: "dev" },
    name: { type: "string", default: "Dev" },
  } });
  const email = (values.email || "").trim().toLowerCase();
  const username = values.username.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw new Error("Informe --email com um endereço válido.");
  if (!/^[a-z0-9._-]{3,30}$/.test(username) || !values.name.trim() || values.name.trim().length > 100)
    throw new Error("Nome ou usuário inválido.");
  if (db.prepare("SELECT 1 FROM users WHERE lower(email)=? OR username=?").get(email, username))
    throw new Error("Email ou usuário já existe; nenhuma conta foi alterada.");
  const password = crypto.randomBytes(18).toString("base64url");
  db.prepare(`INSERT INTO users (id,name,username,email,password_hash,account_role,created_at)
    VALUES (?,?,?,?,?,'dev',?)`).run(crypto.randomUUID(), values.name.trim(), username, email,
    bcrypt.hashSync(password, 12), new Date().toISOString());
  console.log(`Conta dev criada.\nEmail: ${email}\nUsuário: ${username}\nSenha: ${password}\nGuarde a senha; ela não será mostrada novamente.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
