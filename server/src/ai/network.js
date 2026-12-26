import { foldTerm, unblocked } from "../feed-schema.js";

// The provider only expands the request into skills. Identities stay in SQLite.
export const networkTask = 'Extraia de solicitacao as habilidades e profissões citadas. Oriente a pessoa a fazer conexões profissionais. Retorne somente JSON. Em terms, liste primeiro as tecnologias citadas literalmente e depois competências relacionadas, de um a seis termos de até 40 caracteres. Em advice, escreva uma dica concreta para encontrar profissionais com essas habilidades. Não invente nomes nem pessoas.';

export function connections(db, viewer, response, openResume) {
  const { advice, terms } = JSON.parse(response);
  if (typeof advice !== "string" || !advice.trim() || !Array.isArray(terms) ||
      terms.length < 1 || terms.length > 6 || terms.some(term =>
        typeof term !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N} +.#-]{1,39}$/u.test(term))) {
    throw Error("Formato inválido");
  }
  const adult = db.prepare("SELECT 1 FROM profile_identity WHERE user_id=? AND json_extract(policy,'$.age')='adult'");
  if (!adult.get(viewer)) return { answer: advice, ageRequired: true };

  const rows = db.prepare(`
    SELECT u.id, u.name, u.username, u.role, p.sealed
    FROM profile_identity p JOIN users u ON u.id=p.user_id
    WHERE u.public_profile=1 AND u.id<>@viewer AND json_extract(p.policy,'$.age')='adult'
      AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)
      AND ${unblocked("u.id")}
      AND NOT EXISTS (SELECT 1 FROM follows WHERE follower_id=@viewer AND following_id=u.id)
      AND NOT EXISTS (SELECT 1 FROM feed_restrictions WHERE
        (owner_id=@viewer AND target_id=u.id) OR (target_id=@viewer AND owner_id=u.id))
    ORDER BY p.rowid DESC LIMIT 1500
  `);
  const normalize = text => " " + foldTerm(text).replace(/[^\p{L}\p{N}+#]+/gu," ").trim() + " ";
  const keys = new Map(terms.map(term => [normalize(term),term]));
  const matches = [];
  for (const { sealed, ...person } of rows.iterate({ viewer, now: new Date().toISOString() })) {
    const {skills} = openResume(person.id,sealed);
    const fields = [normalize(person.role), normalize(skills || "")];
    const common = [...keys].filter(([key]) => fields.some(field => field.includes(key))).map(([,term])=>term);
    if (common.length) matches.push({ ...person, common });
  }
  matches.sort((a,b) => b.common.length - a.common.length || a.username.localeCompare(b.username));
  return { answer: advice, people: matches.slice(0,5) };
}
