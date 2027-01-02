import { StatusLabel, useLanguage } from "./Locale.jsx";
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ReportDialog } from "./Reports.jsx";
import CommentShare from "./CommentShare.jsx";
import { api } from "./api.js";

function CommentContent({ comment, onRefresh, Image, canPin, mine, route, onSaved, onRemoved, postId, Modal, onFlash, targetCommentId, targetCommentLabel }) {
  const { t } = useLanguage();
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reported, setReported] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [value, setValue] = useState("");
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  const [latest, setLatest] = useState(null);
  const input = useRef(null);
  const target = useRef(null);
  const targeted = !comment.deleted && targetCommentId === comment.id;
  useLayoutEffect(() => {
    if (!targeted || !target.current) return;
    target.current.scrollIntoView?.({ block: "center" });
    target.current.focus({ preventScroll: true });
  }, [targeted]);
  const editButton = useRef(null);
  const restoreFocus = useRef(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (editing) input.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      editButton.current?.focus();
    }
  }, [editing]);

  function open() {
    setValue(comment.text);
    setVersion(comment.editVersion ?? 0);
    setChanged(false);
    setLatest(null);
    setError("");
    restoreFocus.current = true;
    setEditing(true);
  }
  async function run(action) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setBusy(true);
    try {
      await action(controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason.message);
        if (reason.code === "COMMENT_EDIT_CONFLICT") {
          setChanged(true);
          setLatest(null);
        }
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const save = (event) => {
    event.preventDefault();
    if (!value.trim() || (changed && !latest)) return;
    return run(async (signal) => {
      const updated = await api(`${route}/${encodeURIComponent(comment.id)}`, {
        method: "PATCH", body: JSON.stringify({ text: value, editVersion: latest?.editVersion ?? version }), signal,
      });
      if (!signal.aborted) {
        onSaved(updated);
        setEditing(false);
      }
    });
  };
  const seeCurrent = () => run(async (signal) => {
    const rows = await api(route, { signal });
    const current = rows.find((row) => row.id === comment.id);
    if (!current && !signal.aborted) return setError(<StatusLabel label="O comentário não está mais disponível." />);
    if (!signal.aborted) setLatest(current);
  });

  if (comment.deleted) return <p className="comment comment-removed">{t("Comentário apagado.")}</p>;
  const remove = () => run(async (signal) => {
    await api(`${route}/${encodeURIComponent(comment.id)}`, { method: "DELETE", signal });
    if (!signal.aborted) onRemoved(comment.id);
  });
  const toggle = (action, active) => run(async (signal) => {
    await api(`${route}/${encodeURIComponent(comment.id)}/${action}`, { method: active ? "DELETE" : "PUT", signal });
    if (!signal.aborted) await onRefresh(signal);
  });
  return <div className={targeted ? "comment comment-targeted" : "comment"}
    ref={targeted ? target : undefined} tabIndex={targeted ? -1 : undefined}
    role={targeted ? "group" : undefined} aria-label={targeted ? t(targetCommentLabel || "Comentário da notificação") : undefined}>
    <b>{comment.user?.name || t("Conta")}</b>{comment.editedAt && <small className="comment-edited"> · {t("Editado")}</small>}
    {editing ? <form className="comment-editor" onSubmit={save}>
      <label>{t("Editar comentário")}
        <textarea ref={input} maxLength={2000} value={value} onChange={(event) => setValue(event.target.value)} disabled={busy} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {changed && !latest && <button className="secondary" type="button" onClick={seeCurrent} disabled={busy}>{t("Ver versão atual")}</button>}
      {latest && <p>{t("Versão atual")}: {latest.text}</p>}
      <div className="comment-editor-actions">
        <button className="secondary" type="button" disabled={busy} onClick={() => setEditing(false)}>{t("Cancelar edição")}</button>
        <button className="primary" type="submit" disabled={busy || !value.trim() || (changed && !latest)}>{t("Salvar comentário")}</button>
      </div>
    </form> : <>
      {comment.pinned && <small>{t("Fixado")}</small>}
      <span>{comment.text}</span>
      {comment.file && <Image file={comment.file} imageAlt={comment.text} />}
      {!confirming && <>
        <button type="button" className="comment-reply-button" disabled={busy} aria-pressed={!!comment.liked}
          onClick={() => toggle("like", comment.liked)}>{t(comment.liked ? "Descurtir comentário" : "Curtir comentário")} · {comment.likes || 0}</button>
        {canPin && !comment.parentId && <button className="comment-reply-button" type="button" disabled={busy}
          onClick={() => toggle("pin", comment.pinned)}>{t(comment.pinned ? "Desafixar comentário" : "Fixar comentário")}</button>}
        {error && <p role="alert" className="error">{error}</p>}
      </>}
      {mine && !confirming && <>
        <button type="button" ref={editButton} className="comment-reply-button" onClick={open}>{t("Editar meu comentário")}</button>
        <button type="button" className="comment-reply-button" onClick={() => { setError(""); setConfirming(true); }}>{t("Apagar meu comentário")}</button>
      </>}
      {!mine && Modal && <>
        <button type="button" className="comment-reply-button" disabled={reported}
          onClick={() => setReporting(true)}>{t(reported ? "Denúncia enviada" : "Denunciar comentário")}</button>
        {reporting && <ReportDialog Modal={Modal} post={{ id: postId }} comment={comment}
          onClose={() => setReporting(false)} onSent={() => {
            setReporting(false);
            setReported(true);
            onFlash(t("Comentário enviado para revisão."));
          }} />}
      </>}
      {!confirming && Modal && <>
        <button type="button" className="comment-reply-button"
          onClick={() => setSharing(true)}>{t("Compartilhar comentário")}</button>
        {sharing && <CommentShare Modal={Modal} postId={postId} commentId={comment.id} onClose={() => setSharing(false)} />}
      </>}
      {confirming && <div className="comment-editor-actions" role="group" aria-label={t("Apagar comentário")}>
        <p>{t("Apagar o texto deste comentário? As respostas de outras pessoas ficam.")}</p>
        <button type="button" className="secondary" disabled={busy} onClick={() => setConfirming(false)}>{t("Cancelar")}</button>
        <button type="button" className="primary" disabled={busy} onClick={remove}>{t("Apagar comentário")}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>}
    </>}
  </div>;
}

function CommentThread({ root, replies, onReply, busy, currentUserId, contentProps }) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(null);
  const region = useId();
  const count = replies.length;
  const hasTarget = replies.some((reply) => !reply.deleted && reply.id === contentProps.targetCommentId);
  const shown = expanded ?? (count <= 3 || hasTarget);
  const replyLabel = `${count} ${t(count === 1 ? "resposta" : "respostas")}`;
  return <li className="comment-thread">
    <CommentContent comment={root} mine={!!currentUserId && root.user?.id === currentUserId} {...contentProps} />
    {(!root.deleted || count > 0) && <div className="comment-thread-actions">
      {!root.deleted && <button className="comment-reply-button" type="button" disabled={busy}
        aria-label={`${t("Responder ao comentário de")} ${root.user?.name || t("Conta")}`}
        onClick={() => { setExpanded(true); onReply(root); }}>{t("Responder")}</button>}
      {count > 0 && <button className="comment-reply-button comment-toggle-replies" type="button"
        aria-controls={region} aria-expanded={shown} onClick={() => setExpanded(!shown)}>
        {t(shown ? "Ocultar" : "Ver")} {replyLabel}
      </button>}
    </div>}
    {count > 0 && <ul id={region} className="comment-replies" hidden={!shown} aria-label={t("Respostas ao comentário")}>
      {replies.map((reply) => <li key={reply.id}>
        <CommentContent comment={reply} mine={!!currentUserId && reply.user?.id === currentUserId} {...contentProps} />
      </li>)}
    </ul>}
  </li>;
}

export default function CommentThreads({ comments, onRefresh, Image, canPin, onReply, busy, currentUserId, postId, onSaved, onRemoved, Modal, onFlash, targetCommentId, targetCommentLabel }) {
  const { t } = useLanguage();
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
  const contentProps = { onRefresh, Image, canPin, route: `/posts/${encodeURIComponent(postId)}/comments`, postId, Modal, onFlash, onSaved, onRemoved, targetCommentId, targetCommentLabel };
  return <ul className="comment-threads" aria-label={t("Comentários")}>
    {top.map((root) => <CommentThread key={root.id} root={root} replies={replies.get(root.id) || []}
      onReply={onReply} busy={busy} currentUserId={currentUserId} contentProps={contentProps} />)}
  </ul>;
}
