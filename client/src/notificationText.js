// The API stores these fixed descriptions separately from actor names and targets.
// Match the whole phrase and event type so older or unknown content stays intact.
const descriptions = {
  follow: {
    "começou a seguir você.": "started following you.",
    "pediu para seguir você. Veja Solicitações no seu perfil.": "requested to follow you. See Follow requests on your profile.",
    "aceitou seu pedido para seguir.": "accepted your follow request.",
  },
  like: {
    "curtiu sua publicação.": "liked your post.",
  },
  comment: {
    "mencionou você em uma publicação.": "mentioned you in a post.",
    "convidou você para editar uma publicação.": "invited you to edit a post.",
    "respondeu ao seu comentário.": "replied to your comment.",
    "comentou na sua publicação.": "commented on your post.",
  },
  repost: {
    "repostou sua publicação.": "reposted your post.",
    "citou sua publicação.": "quoted your post.",
  },
  message: {
    "enviou uma mensagem.": "sent you a message.",
    "iniciou uma transmissão no espaço.": "started a live stream in the space.",
    "propôs transferir um espaço para você.": "offered to transfer a space to you.",
    "aceitou a propriedade do espaço.": "accepted ownership of the space.",
    "convidou você para um projeto.": "invited you to a project.",
    "convidou você para um espaço.": "invited you to a space.",
    "atribuiu uma tarefa a você.": "assigned a task to you.",
    "publicou no seu espaço.": "posted in your space.",
  },
};

export function notificationText({ type, message }, locale) {
  if (locale !== "en" || !Object.hasOwn(descriptions, type)) return message;
  const phrases = descriptions[type];
  return Object.hasOwn(phrases, message) ? phrases[message] : message;
}
