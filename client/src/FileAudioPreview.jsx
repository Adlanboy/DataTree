import React, { useState } from "react";
import { useMediaSource } from "./media-stream.js";

export default function FileAudioPreview({ file, Modal, onClose, closeLabel = "Voltar aos arquivos" }) {
  const [attempt, setAttempt] = useState(0);
  const { source, error, setError } = useMediaSource(file, true, attempt);
  const src = source?.url;
  return (
    <Modal title="Prévia do áudio" className="file-audio-preview" onClose={onClose}>
      <p>{file.name}</p>
      {error ? <>
        <p className="error" role="alert">{error}</p>
        <button className="secondary" type="button" onClick={() => {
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
