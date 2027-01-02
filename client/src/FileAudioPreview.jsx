import { MediaLabel, useMediaLanguage } from "./media-english.js";
import React, { useRef, useEffect, useState } from "react";
import { useMediaSource } from "./media-stream.js";

export default function FileAudioPreview({ file, Modal, onClose, closeLabel = "Voltar aos arquivos" }) {
  const { t, locale } = useMediaLanguage();
  const player = useRef(null);
  const [rate, setRate] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const { source, error, setError } = useMediaSource(file, true, attempt);
  const src = source?.url;
  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    return () => {
      if (!audio.paused) audio.pause();
      audio.removeAttribute("src");
      if (audio.networkState !== 0) audio.load();
    };
  }, [src, error]);
  return (
    <Modal title={t("Prévia do áudio")} className="file-audio-preview" onClose={onClose}>
      <p>{file.name}</p>
      {error ? <>
        <p className="error" role="alert">{error}</p>
        <button className="secondary" type="button" onClick={() => {
          setError("");
          setAttempt((value) => value + 1);
        }}>{t("Tentar novamente")}</button>
      </> : src ? <>
        <audio ref={player} src={src} preload="metadata" controls tabIndex={0} aria-label={file.name}
          onLoadedMetadata={e => { e.currentTarget.playbackRate = rate; }}
          onRateChange={e => setRate(e.currentTarget.playbackRate)}
          onError={() => setError(<MediaLabel label="O navegador não conseguiu reproduzir este áudio. Você ainda pode baixar o arquivo." />)} />
        <label>{t("Velocidade")}
          <select value={rate} onChange={e => {
            player.current.playbackRate = Number(e.target.value);
            setRate(player.current.playbackRate);
          }}>
            {[...new Set([0.5, 1, 1.25, 1.5, 2, rate])].sort((a,b) => a-b).map(speed =>
              <option key={speed} value={speed}>{speed.toLocaleString(locale)}×</option>)}
          </select>
        </label>
      </>
        : <p role="status">{t("Carregando áudio…")}</p>}
      <button className="secondary" type="button" onClick={onClose}>{t(closeLabel)}</button>
    </Modal>
  );
}
