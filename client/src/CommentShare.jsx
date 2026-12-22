import { useLanguage } from "./Locale.jsx";
import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";

export function sharedCommentId(params) {
  const candidate = params.get("comment");
  return params.has("post") && candidate && /^[a-zA-Z0-9_-]{1,100}$/.test(candidate) ? candidate : null;
}

export default function CommentShare({ postId, commentId, Modal, onClose }) {
  const { t } = useLanguage();
  const input = useRef(null);
  const [status, setStatus] = useState("");
  const url = new URL("/", window.location.origin);
  url.searchParams.set("post", postId);
  url.searchParams.set("comment", commentId);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus("Link do comentário copiado.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus("Link selecionado. Copie pelo menu do aparelho.");
    }
  }
  return createPortal(<Modal title={t("Compartilhar comentário")} className="profile-share" onClose={onClose}>
    <p>{t("O link leva direto ao comentário. Só consegue abrir quem entrar no DataTree e tiver acesso à publicação.")}</p>
    <label>{t("Link do comentário")}
      <input ref={input} type="url" value={url.href} readOnly onFocus={(event) => event.target.select()} />
    </label>
    <button className="primary" type="button" onClick={copy}>{t("Copiar link")}</button>
    {status && <p role="status">{t(status)}</p>}
  </Modal>, document.body);
}
