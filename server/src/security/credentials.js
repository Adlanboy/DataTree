import bcrypt from "bcryptjs";
import { createInviteStore } from "../invites.js";

// Credential routes share the same response and session policy as passkeys and
// Google login. An invitation is claimed only in the user insertion transaction.
export function installCredentials(app, {
  db, accounts, respond, id, now, text, invalid,
}) {
  const registrationInvites = createInviteStore(db);
  const inviteOnly = process.env.DATATREE_INVITE_ONLY === "1";
  const inviteRequired = (res) => res.status(403).json({
    code: "INVITE_REQUIRED", error: "Use um convite válido, dentro do prazo e ainda não utilizado.",
  });
  app.get("/api/auth/options", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ inviteOnly });
  });
  app.post("/api/auth/register", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const body = req.body || {};
    const invite = inviteOnly ? registrationInvites.validate(body.inviteCode) : null;
    if (inviteOnly && !invite) return inviteRequired(res);
    const name = text(body.name, "Nome", 100, { required: true });
    const cleanUsername = text(body.username, "Usuário", 31, { required: true })
      .replace(/^@/, "")
      .toLowerCase();
    const email = text(body.email, "Email", 254, {
      required: true,
    }).toLowerCase();
    const password = text(body.password, "Senha", 72, {
      required: true,
      trim: false,
    });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw invalid("Email inválido.");
    if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72)
      throw invalid(
        "A senha precisa ter pelo menos 6 caracteres e no máximo 72 bytes.",
      );
    if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername))
      throw invalid("Usuário: use 3–30 caracteres (a-z, 0-9, ponto, _ ou -).");
    if (
      db
        .prepare("SELECT 1 FROM users WHERE lower(email)=? OR username=?")
        .get(email, cleanUsername)
    )
      return res.status(409).json({ error: "Email ou usuário já cadastrado." });
    const user = {
      id: id(),
      name,
      username: cleanUsername,
      email,
      password_hash: await bcrypt.hash(password, 10),
      bio: "",
      role: "Usuário",
      city: "",
      website: "",
      avatar_url: "",
      public_profile: 1,
      show_on_map: 0,
      latitude: null,
      longitude: null,
      created_at: now(),
    };
    try {
      const created = db.transaction(() => {
        if (inviteOnly && !registrationInvites.claim(invite)) return false;
        db.prepare(
          `INSERT INTO users (id,name,username,email,password_hash,bio,role,city,website,avatar_url,public_profile,show_on_map,latitude,longitude,created_at)
          VALUES (@id,@name,@username,@email,@password_hash,@bio,@role,@city,@website,@avatar_url,@public_profile,@show_on_map,@latitude,@longitude,@created_at)`,
        ).run(user);
        return true;
      })();
      if (!created) return inviteRequired(res);
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        return res.status(409).json({ error: "Email ou usuário já cadastrado." });
      throw error;
    }
    respond(res.status(201), user, accounts.issue(user, req));
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      Buffer.byteLength(password, "utf8") > 72
    )
      return res.status(401).json({ error: "Email ou senha inválidos." });
    const user = db
      .prepare("SELECT * FROM users WHERE lower(email)=lower(?)")
      .get(String(email || "").trim());
    if (
      !user ||
      !(await bcrypt.compare(String(password || ""), user.password_hash))
    )
      return res.status(401).json({ error: "Email ou senha inválidos." });
    accounts.login(req,res,user);
  });
}
