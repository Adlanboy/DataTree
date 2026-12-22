import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

function usePostDraft({ visible, text, fileId, imageAlt, options, setOptions, publishing, setText, setFileId, setImageAlt, onFlash }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(undefined);
  const [revision, setRevision] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const mutation = useRef(0);
  const [auto, setAuto] = useState(false);
  const [online, setOnline] = useState(navigator.onLine !== false);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const revisionAtStart = mutation.current;
    const controller = new AbortController();
    const { signal } = controller;
    api("/me/post-draft", { signal }).then((payload) => {
      if (!signal.aborted && revisionAtStart === mutation.current) setDraft(payload?.draft ?? null);
    }).catch((failure) => {
      if (!signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [attempt, visible]);

  function conflicts() {
    setAttempt((n) => n + 1);
  }
  function resume() {
    if (!draft) return;
    if ((text.trim() || fileId || Object.keys(options).length) && (text !== draft.content ||
        (fileId || null) !== draft.fileId || (imageAlt || "") !== (draft.imageAlt || "") ||
        JSON.stringify(options) !== JSON.stringify(draft.options || {})) &&
        !confirm(t("Retomar o rascunho salvo no lugar do que está escrito aqui?"))) return;
    setOptions(draft.options || {});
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
  async function save(automatic = false) {
    if (working || publishing || draft === undefined || (!text.trim() && !fileId)) return;
    if (revision && draft?.revision !== revision) return;
    if (draft && !revision && (automatic || !confirm(t("Substituir o rascunho guardado pelo texto atual?")))) return;
    setWorking(true);
    setError("");
    try {
      const data = await api("/me/post-draft", {
        method: "PUT",
        body: JSON.stringify({ content: text, fileId: fileId || null, revision: revision ?? draft?.revision ?? null,
          ...(Object.keys(options).length ? { options } : {}),
          ...(fileId && imageAlt ? { imageAlt } : {}) }),
      });
      mutation.current++;
      setDraft(data.draft);
      setRevision(data.draft.revision);
      if (!automatic) onFlash(t("Rascunho guardado na sua conta."));
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "DRAFT_CONFLICT") conflicts();
    } finally {
      setWorking(false);
    }
  }
  async function discard() {
    if (working || !draft || !confirm(t("Descartar o rascunho guardado na sua conta?"))) return;
    const removing = draft.revision;
    setWorking(true);
    setError("");
    try {
      await api(`/me/post-draft/${encodeURIComponent(removing)}`, { method: "DELETE" });
      mutation.current++;
      setDraft(null);
      setAuto(false);
      if (revision === removing) setRevision(null);
      onFlash(t("Rascunho descartado. O texto aberto não foi apagado."));
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "DRAFT_CONFLICT") conflicts();
    } finally {
      setWorking(false);
    }
  }
  function published() {
    if (revision) {
      mutation.current++;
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
  useEffect(() => {
    if (!auto || !online || error || working || publishing || stale || draft === undefined ||
      (draft && !revision) || (!text.trim() && !fileId)) return;
    if (draft && text === draft.content && fileId === (draft.fileId || "") &&
      imageAlt.trim() === (draft.imageAlt || "") && JSON.stringify(options) === JSON.stringify(draft.options || {})) return;
    const timer = setTimeout(() => save(true), 1200);
    return () => clearTimeout(timer);
  }, [auto, online, error, working, publishing, stale, draft, revision, text, fileId, imageAlt, options]);
  return { draft, revision, stale, working, error, auto, setAuto, save: () => save(false), resume, discard, unlink, published, publishFailure,
    retry: () => { setError(""); conflicts(); } };
}

// Keep the composer with the signed-in app, not with the Feed screen.
export function useFeedComposer(visible, onFlash, restrictPlace = false) {
  const { t } = useLanguage();
  const [text, setText] = useState("");
  const [fileId, setFileId] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [options, setOptions] = useState({});
  const [publishing, setPublishing] = useState(false);
  const sending = useRef(false);
  const draft = usePostDraft({ visible, text, fileId, imageAlt, options, setOptions, publishing, setText, setFileId, setImageAlt, onFlash });

  function chooseFile(value) {
    setOptions(({ images, ...other }) => other);
    setFileId(value);
    setImageAlt("");
  }
  async function publish(onPublished) {
    if ((!text.trim() && !fileId) || sending.current || draft.working || draft.stale) return;
    sending.current = true;
    setPublishing(true);
    try {
      await api("/posts", {
        method: "POST",
        body: JSON.stringify({
          content: text,
          fileId: fileId || null,
          ...(fileId && imageAlt ? { imageAlt } : {}),
          ...(options.audience ? { audience: options.audience } : {}),
          ...(!restrictPlace && options.place ? { place: options.place } : {}),
          ...(options.story ? { story: true } : {}),
          ...(options.sensitive ? { sensitive: true } : {}),
          ...(options.schedule ? { publishAt: new Date(options.schedule).toISOString() } : {}),
          ...(options.choices?.trim() ? { poll: options.choices.split("\n").filter((line) => line.trim()) } : {}),
          ...(options.images?.length ? { images: options.images } : {}),
          ...(draft.revision ? { draftRevision: draft.revision } : {}),
        }),
      });
      draft.published();
      setOptions({});
      setText("");
      chooseFile("");
      onPublished();
      onFlash(t(options.schedule ? "Publicação agendada." : options.story ? "Story publicado." : "Publicação criada."));
    } catch (failure) {
      if (!draft.publishFailure(failure)) onFlash(failure.message);
    } finally {
      sending.current = false;
      setPublishing(false);
    }
  }
  return { text, fileId, imageAlt, options, setOptions, restrictPlace, publishing, draft, setText, chooseFile, setImageAlt, publish };
}

export function DraftControls({ state, canSave, publishing, online = true }) {
  const { t } = useLanguage();
  const disabled = publishing || state.working;
  const active = state.revision && !state.stale;
  return (
    <div className="composer-draft">
      {state.error && <p className="error" role="alert">{state.error} {state.draft === undefined &&
        <button className="secondary" disabled={!online} onClick={state.retry}>{t("Tentar carregar rascunho")}</button>}</p>}
      {state.draft && <p>{t(active ? "Editando o rascunho guardado." : "Há um rascunho guardado na sua conta.")}</p>}
      {state.stale && <p>{t("O rascunho guardado mudou. Retome a versão salva ou mantenha este texto como uma nova publicação.")}</p>}
      <label className="feed-choice"><input type="checkbox" checked={state.auto} disabled={disabled}
        onChange={(event) => state.setAuto(event.target.checked)} />{t("Salvar automaticamente na minha conta")}</label>
      {state.auto && state.draft && !active && <p>{t("Retome o rascunho salvo ou substitua manualmente para ativar a gravação.")}</p>}
      {state.auto && state.working && <p role="status">{t("Guardando…")}</p>}
      <div className="composer-draft-actions">
        <button type="button" className="secondary" onClick={state.save}
          disabled={!online || disabled || !canSave || state.draft === undefined || state.stale}>{t("Salvar rascunho")}</button>
        {state.draft && !active && <button type="button" className="secondary" disabled={disabled} onClick={state.resume}>{t("Retomar rascunho")}</button>}
        {state.draft && <button type="button" className="secondary" disabled={!online || disabled} onClick={state.discard}>{t("Descartar rascunho salvo")}</button>}
        {state.stale && <button type="button" className="secondary" disabled={disabled} onClick={state.unlink}>{t("Manter meu texto separado")}</button>}
      </div>
    </div>
  );
}
