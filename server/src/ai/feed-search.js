import { foldTerm, postVisibility } from "../feed-schema.js";

export const feedTask = 'Reformule a consulta para busca semântica. Retorne apenas JSON, como {"terms":["transporte","mobilidade urbana","ônibus"]}. Inclua os principais termos originais e sinônimos pertinentes, em português ou no idioma da consulta. De um a oito termos ou frases curtas de até 48 caracteres cada, somente letras, números e espaços. Não adicione nomes de pessoas nem identificadores.';

// The provider never sees the index or its matches. It may only supply short,
// quoted phrases. Fetch current rows after the round trip, never from a cache.
export function feedSearch(db,viewer,answer) {
  const {terms}=JSON.parse(answer);
  if (!Array.isArray(terms) || !terms.length || terms.length>8 ||
      terms.some(term=>typeof term!=="string" || term.length>48 ||
        !/^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+){0,4}$/u.test(term) || term.length<2))
    throw Error("Termos inválidos");
  const concepts=[...new Map(terms.map(term=>[foldTerm(term),term])).values()];
  const match=concepts.map(term=>'"'+term+'"').join(" OR ");
  const posts=db.prepare(`
    SELECT p.id, u.username, snippet(dt_search_index,1,'«','»','…',25) AS excerpt
    FROM dt_search_index
    JOIN dt_search_keys k ON k.seq=dt_search_index.rowid AND k.kind='post'
    JOIN posts p ON p.id=k.entity_id JOIN users u ON u.id=p.author_id
    WHERE dt_search_index MATCH @match AND ${postVisibility}
      AND p.sensitive=0 AND p.story_until IS NULL AND (p.publish_at IS NULL OR p.publish_at<=@now)
      AND NOT EXISTS (SELECT 1 FROM hidden_posts WHERE user_id=@viewer AND post_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM feed_mutes WHERE owner_id=@viewer AND target_id=p.author_id)
      AND NOT EXISTS (SELECT 1 FROM feed_restrictions WHERE
        (owner_id=@viewer AND target_id=p.author_id) OR (target_id=@viewer AND owner_id=p.author_id))
    ORDER BY bm25(dt_search_index),p.created_at DESC,p.id DESC LIMIT 10
  `).all({match,viewer,now:new Date().toISOString()});
  return {concepts,posts};
}
