import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export function usePostDraft({ text, fileId, imageAlt, setText, setFileId, setImageAlt, onFlash }) {
  const [draft, setDraft] = useState(undefined);
  const [revision, setRevision] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api("/me/post-draft", { signal }).then((payload) => {
      if (!signal.aborted) setDraft(payload?.draft ?? null);
    }).catch((failure) => {
      if (!signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [attempt]);

  function conflicts() {
    setAttempt((n) => n + 1);
  }
  function resume() {
    if (!draft) return;
    if ((text.trim() || fileId) && (text !== draft.content || (fileId || null) !== draft.fileId || (imageAlt || "") !== (draft.imageAlt || "")) &&
        !confirm("Retomar o rascunho salvo no lugar do que está escrito aqui?")) return;
    setText(draft.content);
    setFileId(draft.fileId || "");
    setImageAlt(draft.imageAlt || "");
    setRevision(draft.revision);
    setError("");
  }
  function unlink() {
    setRevision(null);
    setError("");
  }
  async function save() {
    if (working || draft === undefined || (!text.trim() && !fileId)) return;
    if (revision && draft?.revision !== revision) return;
    if (draft && !revision && !confirm("Substituir o rascunho guardado pelo texto atual?")) return;
    setWorking(true);
    setError("");
    try {
      const data = await api("/me/post-draft", {
        method: "PUT",
        body: JSON.stringify({ content: text, fileId: fileId || null, revision: revision ?? draft?.revision ?? null,
          ...(fileId && imageAlt ? { imageAlt } : {}) }),
      });
      setDraft(data.draft);
      setRevision(data.draft.revision);
      onFlash("Rascunho guardado na sua conta.");
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "DRAFT_CONFLICT") conflicts();
    } finally {
      setWorking(false);
    }
  }
  async function discard() {
    if (working || !draft || !confirm("Descartar o rascunho guardado na sua conta?")) return;
    const removing = draft.revision;
    setWorking(true);
    setError("");
    try {
      await api(`/me/post-draft/${encodeURIComponent(removing)}`, { method: "DELETE" });
      setDraft(null);
      if (revision === removing) setRevision(null);
      onFlash("Rascunho descartado. O texto aberto não foi apagado.");
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "DRAFT_CONFLICT") conflicts();
    } finally {
      setWorking(false);
    }
  }
  function published() {
    if (revision) {
      setDraft(null);
      setRevision(null);
      setError("");
    }
  }
  function publishFailure(failure) {
    if (failure.code !== "DRAFT_CONFLICT") return false;
    setError(failure.message);
    conflicts();
    return true;
  }
  const stale = !!revision && draft?.revision !== revision;
  return { draft, revision, stale, working, error, save, resume, discard, unlink, published, publishFailure,
    retry: () => { setError(""); conflicts(); } };
}

export function DraftControls({ state, canSave, publishing }) {
  const disabled = publishing || state.working;
  const active = state.revision && !state.stale;
  return (
    <div className="composer-draft">
      {state.error && <p className="error" role="alert">{state.error} {state.draft === undefined &&
        <button className="secondary" onClick={state.retry}>Tentar carregar rascunho</button>}</p>}
      {state.draft && <p>{active ? "Editando o rascunho guardado." : "Há um rascunho guardado na sua conta."}</p>}
      {state.stale && <p>O rascunho guardado mudou. Retome a versão salva ou mantenha este texto como uma nova publicação.</p>}
      <div className="composer-draft-actions">
        <button type="button" className="secondary" onClick={state.save}
          disabled={disabled || !canSave || state.draft === undefined || state.stale}>Salvar rascunho</button>
        {state.draft && !active && <button type="button" className="secondary" disabled={disabled} onClick={state.resume}>Retomar rascunho</button>}
        {state.draft && <button type="button" className="secondary" disabled={disabled} onClick={state.discard}>Descartar rascunho salvo</button>}
        {state.stale && <button type="button" className="secondary" disabled={disabled} onClick={state.unlink}>Manter meu texto separado</button>}
      </div>
    </div>
  );
}
