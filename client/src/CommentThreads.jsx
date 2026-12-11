import React from "react";

export default function CommentThreads({ comments, onReply, busy }) {
  const roots = new Set(comments.filter((row) => !row.parentId).map((row) => row.id));
  const top = [];
  const replies = new Map();
  for (const row of comments) {
    if (!row.parentId || !roots.has(row.parentId)) top.push(row);
    else {
      if (!replies.has(row.parentId)) replies.set(row.parentId, []);
      replies.get(row.parentId).push(row);
    }
  }
  if (!top.length) return null;
  return <ul className="comment-threads" aria-label="Comentários">
    {top.map((root) => (
      <li key={root.id} className="comment-thread">
        <div className="comment">
          <b>{root.user?.name || "Conta"}</b><span>{root.text}</span>
        </div>
        <button className="comment-reply-button" type="button" disabled={busy}
          aria-label={`Responder ao comentário de ${root.user?.name || "Conta"}`}
          onClick={() => onReply(root)}>Responder</button>
        {!!replies.get(root.id)?.length && <ul className="comment-replies" aria-label="Respostas ao comentário">
          {replies.get(root.id).map((reply) => <li className="comment" key={reply.id}>
            <b>{reply.user?.name || "Conta"}</b><span>{reply.text}</span>
          </li>)}
        </ul>}
      </li>
    ))}
  </ul>;
}
