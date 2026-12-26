import { useLanguage } from "./Locale.jsx";
import React, { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api.js";
import ImageAltField from "./ImageAltField.jsx";

export default function PostEdit({ Modal, post, isVideo, onClose, onSaved }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(post.content || "");
  const [imageAlt, setImageAlt] = useState(post.imageAlt || "");
  const hasImage = post.file?.type?.startsWith("image/");
  const [version, setVersion] = useState(post.editVersion ?? 0);
  const [latest, setLatest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const route = `/posts/${encodeURIComponent(post.id)}`;

  async function save(event) {
    event.preventDefault();
    if (busy || (changed && !latest)) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(route, {
        method: "PATCH",
        body: JSON.stringify({ content: draft, editVersion: latest?.editVersion ?? version, ...(hasImage ? { imageAlt } : {}) }),
      });
      onSaved({ content: result.content, imageAlt: result.imageAlt, editedAt: result.editedAt, editVersion: result.editVersion });
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "POST_EDIT_CONFLICT") {
        setChanged(true);
        setLatest(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function seeCurrent() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const current = await api(route);
      setLatest(current);
      setVersion(current.editVersion);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <Modal title={isVideo ? t("Editar legenda") : t("Editar publicação")} onClose={onClose} busy={busy}>
      <form className="post-edit-form" onSubmit={save}>
        <label>{isVideo ? t("Legenda") : t("Texto da publicação")}
          <textarea maxLength={5000} disabled={busy} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        {hasImage && <ImageAltField value={imageAlt} onChange={setImageAlt} disabled={busy} />}
        {error && <div className="error" role="alert">{error}</div>}
        {changed && !latest && <button type="button" className="secondary" disabled={busy} onClick={seeCurrent}>{t("Ver versão atual")}</button>}
        {latest && <div className="selected-file">
          <strong>{t("Versão publicada agora")}</strong>
          <p>{latest.content || t("Sem texto.")}</p>
          {hasImage && <p>{t("Descrição da imagem:")} {latest.imageAlt || t("Não preenchida.")}</p>}
        </div>}
        <button type="submit" className="primary"
          disabled={busy || (changed && !latest) || (!draft.trim() && !post.file)}>
          {busy ? t("Aguarde…") : latest ? t("Salvar meu texto no lugar da versão atual") : t("Salvar edição")}
        </button>
      </form>
    </Modal>, document.body,
  );
}
