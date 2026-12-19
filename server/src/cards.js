import { limiter } from "./security/transport.js";
import { createHash } from "node:crypto";

const icons = new Set(["link","briefcase","code","video","music","shop","book","globe"]);
const key = url => createHash("sha256").update(url).digest("hex");
const themes = new Set(["grafite", "claro", "floresta"]);

export function installCards(app, { db, auth, invalid, text, restriction }) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_cards (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL,
    theme TEXT NOT NULL, links TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1))
  );
  CREATE TABLE IF NOT EXISTS card_clicks (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url_hash TEXT NOT NULL, clicks INTEGER NOT NULL,
    PRIMARY KEY(user_id,url_hash)
  )`);
  const count = db.prepare("SELECT clicks FROM card_clicks WHERE user_id=? AND url_hash=?");
  const bump = db.prepare(`INSERT INTO card_clicks VALUES (?,?,1)
    ON CONFLICT(user_id,url_hash) DO UPDATE SET clicks=clicks+1`);
  const ownCard = db.prepare("SELECT * FROM profile_cards WHERE user_id=?");
  const unset = db.prepare("UPDATE profile_cards SET published=0 WHERE user_id=?");
  const publicCard = db.prepare(`SELECT c.user_id,c.title,c.description,c.theme,c.links,u.username,u.banned_at,u.suspended_until
    FROM profile_cards c JOIN users u ON u.id=c.user_id
    WHERE u.username=? AND u.public_profile=1 AND c.published=1`);
  const fields = (row, username) => ({
    username, title: row.title, description: row.description, theme: row.theme,
    links: JSON.parse(row.links),
  });
  const response = (account) => {
    const card = ownCard.get(account.id);
    return card ? { ...fields(card, account.username),
        clicks: JSON.parse(card.links).map(link => count.get(account.id, key(link.url))?.clicks || 0),
        published: !!card.published }
      : { username: account.username, title: account.name.slice(0, 80), description: "", theme: "grafite", links: [], published: false };
  };
  const noStore = (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); };

  app.get("/api/public/cards/:username", noStore, (req, res) => {
    const username = req.params.username.toLowerCase();
    const row = /^[a-z0-9._-]{3,30}$/.test(username) ? publicCard.get(username) : null;
    if (!row || restriction(row)) return res.status(404).json({ error: "Este cartão está indisponível." });
    res.json(fields(row, username));
  });
  app.post("/api/public/cards/:username/click", noStore, limiter(60,60000), (req,res) => {
    const username = req.params.username.toLowerCase();
    const row = /^[a-z0-9._-]{3,30}$/.test(username) ? publicCard.get(username) : null;
    const index = req.body?.index;
    const link = row && Number.isInteger(index) && JSON.parse(row.links)[index];
    if (!link || restriction(row) || req.body.url !== link.url) return res.sendStatus(404);
    bump.run(row.user_id,key(link.url));
    res.sendStatus(204);
  });
  app.get("/api/me/card", auth, noStore, (req, res) => res.json(response(req.account)));
  app.put("/api/me/card", auth, noStore, (req, res) => {
    const body = req.body || {};
    if (typeof body.published !== "boolean") throw invalid("Escolha se o cartão fica público.");
    if (body.published && !req.account.public_profile)
      return res.status(409).json({ error: "Torne seu perfil público antes de publicar o cartão." });
    if (!themes.has(body.theme)) throw invalid("Escolha um dos temas disponíveis.");
    const title = text(body.title, "Título", 80, { required: true });
    const description = text(body.description, "Descrição", 240);
    if (!Array.isArray(body.links) || body.links.length > 8) throw invalid("Adicione até oito links.");
    if (body.published && !body.links.length) throw invalid("Adicione pelo menos um link para publicar.");
    const links = body.links.map((link) => {
      const label = text(link?.label, "Nome do link", 48, { required: true });
      const url = text(link?.url, "Endereço do link", 1024, { required: true });
      let target;
      try { target = new URL(url); } catch { throw invalid("Use um endereço HTTPS válido para cada link."); }
      if (target.protocol !== "https:" || !url.startsWith("https://") || target.username || target.password || target.href.length > 1024)
        throw invalid("Use links HTTPS válidos e sem credenciais no endereço.");
      if (link.icon !== undefined && !icons.has(link.icon)) throw invalid("Ícone inválido.");
      return { label, url: target.href, ...(link.icon && { icon: link.icon }) };
    });
    db.transaction(() => {
      for (const { url_hash } of db.prepare("SELECT url_hash FROM card_clicks WHERE user_id=?").all(req.user.id))
        if (!links.some(link => key(link.url) === url_hash))
          db.prepare("DELETE FROM card_clicks WHERE user_id=? AND url_hash=?").run(req.user.id,url_hash);
      db.prepare(`INSERT INTO profile_cards (user_id,title,description,theme,links,published) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET title=excluded.title, description=excluded.description,
        theme=excluded.theme, links=excluded.links, published=excluded.published`)
      .run(req.user.id, title, description, body.theme, JSON.stringify(links), Number(body.published));
    })();
    res.json(response(req.account));
  });
  app.post("/api/me/card/unpublish", auth, noStore, (req, res) => {
    unset.run(req.user.id);
    res.json(response(req.account));
  });
  return (userId) => unset.run(userId);
}
