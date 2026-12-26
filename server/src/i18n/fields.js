const names = {
  "Arquivo":"File", "Assunto":"Subject", "Bio":"Bio", "Busca":"Search", "Chave pública":"Public key",
  "Cidade":"City", "Comentário":"Comment", "Cursor":"Cursor", "Data":"Date", "Descrição":"Description",
  "Descrição da imagem":"Image description", "Destinatário":"Recipient", "Detalhes":"Details", "Email":"Email",
  "Endereço do link":"Link address", "Envio":"Submission", "Filtro":"Filter", "Grupo":"Group",
  "Indicação":"Referral", "Lugar":"Place", "Mensagem":"Message", "Mensagem protegida":"Encrypted message",
  "Motivo":"Reason", "Motivo da revisão":"Reason for review", "Nome":"Name", "Nome da coleção":"Collection name",
  "Nome do arquivo":"File name", "Nome do link":"Link name", "Novo nome":"New name", "Opção":"Option",
  "Participante":"Participant", "Pasta":"Folder", "Pasta atual":"Current folder", "Pesquisa":"Search",
  "Profissão":"Profession", "Publicação":"Post", "Página":"Page", "Rascunho":"Draft", "Repositório":"Repository",
  "Senha":"Password", "Solicitação":"Request", "Tags":"Tags", "Termo":"Term", "Texto":"Text", "Tipo":"Type",
  "Título":"Title", "Usuário":"Username", "Site":"Website", "Foto":"Photo", "Link":"Link",
};

// Match only the server validator's templates and field names.
const pattern=/^(.{1,48}?)( deve ser um texto| é obrigatório|: limite de (\d{1,7}) caracteres|: use uma URL http ou https válida)\.$/u;
export function englishFieldError(message) {
  const match=pattern.exec(message);
  if (!match || !Object.hasOwn(names,match[1])) return;
  const field=names[match[1]];
  if (match[3]) return `Use no more than ${match[3]} characters for “${field}”.`;
  if (match[2]===" deve ser um texto") return `Enter text for “${field}”.`;
  if (match[2]===" é obrigatório") return `Fill in “${field}”.`;
  return `Use a valid HTTP or HTTPS URL for “${field}”.`;
}
