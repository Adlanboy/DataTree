import { StatusLabel, useLanguage } from "../Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { request, downloadFile } from "../api.js";
import { isUploadedAvatar } from "../avatar-image.js";

function Loading() {
  const { t } = useLanguage();
  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    const timer=setTimeout(()=>setSlow(true),3000);
    return ()=>clearTimeout(timer);
  },[]);
  return <div className="dt-skeleton" role="status" aria-live="polite" aria-atomic="true" aria-label={t("Carregando")}>
    <i aria-hidden="true"/><i aria-hidden="true"/><i aria-hidden="true"/>
    {slow && <p>{t("O carregamento está demorando. Verifique a conexão.")}</p>}
  </div>;
}

const fmtSize = (b) =>
  b < 1024
    ? `${b} B`
    : b < 1024 ** 2
      ? `${(b / 1024).toFixed(1)} KB`
      : `${(b / 1024 ** 2).toFixed(1)} MB`;

const fmtDate = (d, locale) =>
  new Date(d).toLocaleString(locale || document.documentElement.lang || "pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const browserIsOnline = () => navigator.onLine !== false;

function subscribeToNetwork(notify) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

function ProtectedImage({ file, imageAlt, onClose }) {
  const { t } = useLanguage();
  const [src, setSrc] = useState(""),
    [error, setError] = useState(""),
    [open, setOpen] = useState(false),
    [original, setOriginal] = useState(false),
    [saving, setSaving] = useState(false),
    [viewerError, setViewerError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const alt = imageAlt || file.name;
  const fileViewer = Boolean(onClose);
  const download = useRef(null);
  useEffect(() => () => download.current?.abort(), []);
  function closeViewer() {
    download.current?.abort();
    download.current = null;
    setSaving(false);
    setOpen(false);
  }
  async function saveImage() {
    if (download.current) return;
    const request = new AbortController();
    download.current = request;
    setSaving(true);
    setViewerError("");
    try {
      await downloadFile(file, { signal: request.signal, cache: "no-store" });
    } catch (reason) {
      if (!request.signal.aborted) setViewerError(reason.message);
    } finally {
      if (download.current === request) {
        download.current = null;
        setSaving(false);
      }
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setSrc("");
    setError("");
    closeViewer();
    (async () => {
      try {
        const response = await request(file.previewUrl, {
          signal: controller.signal, cache: "no-store",
        });
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch (e) {
        if (!controller.signal.aborted) setError(e.message);
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.previewUrl, attempt]);
  const imageError = () => setError(<StatusLabel label="Não foi possível exibir esta imagem." />);
  const viewer = (open || fileViewer) && createPortal(
    <Modal title={fileViewer ? t("Prévia da imagem") : t("Imagem da publicação")} onClose={() => {
      closeViewer();
      onClose?.();
    }} className="post-image-viewer">
      {error ? <div className="image-preview-loading" role="alert">
        {error} {fileViewer && <button type="button" className="secondary" onClick={() => {
          setOriginal(false);
          setAttempt((value) => value + 1);
        }}>{t("Tentar novamente")}</button>}
      </div> : src ? <>
        <div className="post-image-viewer-actions" role="group" aria-label={t("Tamanho da imagem")}>
          <button className="secondary" type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>{t("Ajustar à tela")}</button>
          <button className="secondary" type="button" aria-pressed={original} onClick={() => setOriginal(true)}>{t("Tamanho original")}</button>
        </div>
        <div className="post-image-viewer-stage" data-original={original} tabIndex={0} aria-label={t("Área da imagem")}>
          <img src={src} alt={alt} onError={imageError} />
        </div>
      </> : <p role="status">{t(t("Carregando imagem…"))}</p>}
      <div className="post-image-viewer-footer">
        <small>{file.name}</small>
        {file.downloadUrl && <button className="secondary" type="button" aria-disabled={saving} onClick={saveImage}>
          {saving ? t("Baixando…") : t("Baixar imagem")}
        </button>}
      </div>
      {viewerError && <p className="error" role="alert">{viewerError}</p>}
    </Modal>, document.body);
  if (fileViewer) return viewer;
  return (
    <>
      {src && !error ? <div className="post-image-block">
        <img className="post-image-preview" src={src} alt={alt} onError={imageError} />
        <button type="button" className="secondary post-image-expand" onClick={() => {
          setOriginal(false);
          setViewerError("");
          setOpen(true);
        }}>{t("Ampliar imagem")}</button>
      </div> : <div className="image-preview-loading">{error || t("Carregando imagem…")}</div>}
      {viewer}
    </>
  );
}

function Avatar({ user, large = false, previewSource, decorative = false }) {
  const [failedUrl, setFailedUrl] = useState("");
  const url = previewSource || user?.avatarUrl?.trim();
  return (previewSource || /^https?:\/\//i.test(url || "") || isUploadedAvatar(url)) && url !== failedUrl ? (
    <img
      className={`avatar-img ${large ? "large" : ""}`}
      src={url}
      alt=""
      onError={() => setFailedUrl(url)}
    />
  ) : (
    <div aria-hidden={decorative || undefined} data-initials={decorative ? user.name.slice(0,2).toUpperCase() : undefined} className={`avatar ${large ? "large" : ""}`}>
      {!decorative && (user?.name || "?").slice(0, 2).toUpperCase()}
    </div>
  );
}

function PageTitle({ kicker, title, children }) {
  const { t } = useLanguage();
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{t(kicker)}</div>
        <h1>{kicker === "PERFIL" ? title : t(title)}</h1>
      </div>
      {children}
    </div>
  );
}

function Modal({ title, onClose, children, className = "", busy = false }) {
  const { t } = useLanguage();
  const dialog = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    dialog.current.focus();
    return () => previousFocus?.focus();
  }, []);
  const handleKeyDown = (event) => {
    if (event.key === "Escape" && !busy) {
      event.preventDefault();
      onClose();
    }
    if (event.key !== "Tab") return;
    const panel = dialog.current;
    const controls = [...panel.querySelectorAll("button, input, select, textarea, a[href], audio[controls]")]
      .filter((control) => !control.matches(":disabled") && control.tabIndex >= 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || (event.shiftKey ? [panel, first] : [last]).includes(document.activeElement)) {
      event.preventDefault();
      const next = (event.shiftKey ? last : first) || panel;
      next.focus();
    }
  };
  return (
    <div className="modal-back">
      <div ref={dialog} tabIndex={-1} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={handleKeyDown}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" aria-label={t("Fechar")} onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export { Loading, fmtSize, fmtDate, browserIsOnline, subscribeToNetwork, ProtectedImage, Avatar, PageTitle, Modal };
