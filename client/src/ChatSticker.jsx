import {useLanguage} from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { uploadKey } from "./ChatMedia.jsx";
import { request } from "./api.js";

export function ChatSticker({ onDeviceFile }) {
  const { t } = useLanguage();
  const [emoji,setEmoji]=useState("🌳"), [phrase,setPhrase]=useState("");
  const [error,setError]=useState("");
  const canvas=useRef(null);
  useEffect(() => {
    if (!canvas.current || !window.CanvasRenderingContext2D) return;
    const ctx=canvas.current.getContext("2d");
    ctx.clearRect(0,0,384,384);
    ctx.textAlign="center";
    ctx.font="198px sans-serif";
    ctx.fillText(emoji,192,246,350);
    ctx.font="bold 48px sans-serif";
    ctx.strokeStyle="white";
    ctx.lineJoin="round";
    ctx.lineWidth=15;
    ctx.strokeText(phrase,192,320,344);
    ctx.fillText(phrase,192,320,344);
  },[phrase,emoji]);
  function save() {
    canvas.current.toBlob((blob) => {
      if (!blob) { setError(t("O navegador não conseguiu criar a figurinha.")); return; }
      onDeviceFile(new File([blob],"figurinha-"+uploadKey().slice(0,8)+".png",{type:"image/png"}));
    },"image/png");
  }
  return <details>
    <summary>{t("Criar figurinha")}</summary>
    <label>{t("Emoji ou símbolo")}<input value={emoji} maxLength={12} onChange={(e) => setEmoji(e.target.value)} /></label>
    <label>{t("Frase da figurinha")}<input value={phrase} maxLength={28} onChange={(e) => setPhrase(e.target.value)} /></label>
    <canvas aria-label={t("Prévia da figurinha")} width="384" height="384" style={{display:"block",maxWidth:"100%",width:160}} ref={canvas}/>
    <button type="button" className="secondary" disabled={!emoji.trim()} onClick={save}>{t("Usar figurinha")}</button>
    {error && <p role="alert">{error}</p>}
  </details>;
}

export function StickerImage({ file }) {
  const { t } = useLanguage();
  const [source,setSource]=useState("");
  useEffect(() => {
    const controller=new AbortController();
    let url;
    request(file.previewUrl,{cache:"no-store",signal:controller.signal}).then((response) => response.blob()).then((blob) => {
      if (controller.signal.aborted) return;
      url=URL.createObjectURL(blob);
      setSource(url);
    }).catch(() => {});
    return () => {controller.abort();if (url) URL.revokeObjectURL(url);};
  },[file.previewUrl]);
  return source ? <img src={source} alt={t("Figurinha")} style={{maxWidth:"100%",width:144}}/> : null;
}
