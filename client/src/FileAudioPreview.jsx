import React, { useEffect, useState } from "react";
import { request } from "./api.js";

export default function FileAudioPreview({ file, Modal, onClose, closeLabel = "Voltar aos arquivos" }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl;
    request(file.previewUrl, { cache: "no-store", signal })
      .then((response) => response.blob())
      .then((blob) => {
        if (signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((reason) => { if (!signal.aborted) setError(reason.message); });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.previewUrl, attempt]);
  return (
    <Modal title="Prévia do áudio" className="file-audio-preview" onClose={onClose}>
      <p>{file.name}</p>
      {error ? <>
        <p className="error" role="alert">{error}</p>
        <button className="secondary" type="button" onClick={() => {
          setSrc("");
          setError("");
          setAttempt((value) => value + 1);
        }}>Tentar novamente</button>
      </> : src ? <audio src={src} controls tabIndex={0} aria-label={file.name}
        onError={() => setError("O navegador não conseguiu reproduzir este áudio. Você ainda pode baixar o arquivo.")} />
        : <p role="status">Carregando áudio…</p>}
      <button className="secondary" type="button" onClick={onClose}>{closeLabel}</button>
    </Modal>
  );
}
