import {protectedSeconds,protectedVoice} from "./protected-audio.js";
import {StatusLabel, useLanguage} from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api, request } from "./api.js";
import "./chat-media.css";

const limit = 10 * 1024 ** 2;
const end = (stream) => stream?.getTracks().forEach((track) => track.stop());
export const uploadKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  (value) => value.toString(16).padStart(2, "0")).join("");
const describe = { image: "Foto", audio: "Áudio", video: "Vídeo" };

export function AudioPlayer({ src, label, onError, onEnded }) {
  const { t, locale } = useLanguage();
  const node = useRef(null), graph = useRef(null), canvas = useRef(null);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  function play() {
    if (!window.AudioContext || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (!graph.current) {
      let context;
      try {
        // Test canvas support before redirecting audio away from native playback.
        const ctx = canvas.current.getContext("2d");
        if (!ctx) return;
        context = new window.AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        const source = context.createMediaElementSource(node.current);
        source.connect(context.destination);
        source.connect(analyser);
        graph.current = { analyser, context, ctx };
      } catch {
        context?.close().catch(() => {});
        return;
      }
    }
    graph.current.context.resume().catch(() => {});
    setPlaying(true);
  }
  useEffect(() => {
    const audio=node.current;
    return () => {
      if (!audio.paused) audio.pause();
      graph.current?.context.close().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!playing || !graph.current) return;
    const { analyser, ctx } = graph.current;
    const { width, height } = canvas.current;
    const samples = new Uint8Array(analyser.fftSize);
    const color = window.getComputedStyle(canvas.current).color;
    let frame;
    function draw() {
      analyser.getByteTimeDomainData(samples);
      ctx.clearRect(0,0,width,height);
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      samples.forEach((value,index) => {
        const y = height / 2 + (value - 128) * (height - 4) / 256;
        if (index === 0) ctx.moveTo(0,y);
        else ctx.lineTo(index * width / (samples.length - 1),y);
      });
      ctx.stroke();
      frame = window.requestAnimationFrame(draw);
    }
    draw();
    return () => window.cancelAnimationFrame(frame);
  },[playing]);
  return <>
    <canvas width="512" height="80" className="voice-wave" aria-hidden="true" ref={canvas} />
    <audio aria-label={label} ref={node} controls src={src} onError={onError}
      onPlay={play} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); onEnded?.(); }} />
    <div role="group" aria-label={t("Velocidade")} className="chat-tool-row">
      {[1,1.5,2].map((value) => <button className="secondary" type="button" key={value} aria-pressed={speed === value}
        onClick={() => { node.current.playbackRate = value; setSpeed(value); }}>{value.toLocaleString(locale)}×</button>)}
    </div>
  </>;
}

function Preview({ src, kind, label, onEnded, imageRef }) {
  const { t } = useLanguage();
  const [error, setError] = useState(false);
  if (error) return <p role="alert">{t("Não foi possível abrir esta mídia no aparelho.")}</p>;
  const attrs = { src, onError: () => setError(true) };
  if (kind === "audio") return <AudioPlayer {...attrs} label={label} onEnded={onEnded} />;
  if (kind === "video") return <video {...attrs} controls playsInline aria-label={label} onEnded={onEnded} />;
  return <img {...attrs} ref={imageRef} draggable={false} alt={label} />;
}

export function ChatPlayer({ Modal, file, onClose }) {
  const { t } = useLanguage();
  const [src, setSrc] = useState(""), [error,setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url;
    request(file.previewUrl,{cache:"no-store",signal:controller.signal}).then((r) => r.blob()).then((blob) => {
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(blob);
        setSrc(url);
      }
    }).catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  },[file.previewUrl]);
  return <Modal title={file.previewKind === "audio" ? t("Prévia do áudio") : t("Prévia do vídeo")}
    onClose={onClose} className="chat-studio">
    {src ? <Preview src={src} label={file.name} kind={file.previewKind} />
      : error ? <p role="alert">{error}</p> : <p role="status">{t("Carregando…")}</p>}
    <button type="button" className="secondary" onClick={onClose}>{t("Fechar prévia")}</button>
  </Modal>;
}

export function SingleView({ Modal, message, onClose, onConsumed }) {
  const { t } = useLanguage();
  const [src,setSrc] = useState(""), [error,setError] = useState("");
  const opened = useRef(null);
  const [loading,setLoading] = useState(false);
  const kind = message.once.kind;
  useEffect(() => () => {
    opened.current?.abort();
    if (opened.current?.url) URL.revokeObjectURL(opened.current.url);
  },[]);
  async function consume() {
    if (opened.current) return;
    const controller = new AbortController();
    opened.current = controller;
    setLoading(true);
    try {
      const response = await request("/api/messages/once/" + encodeURIComponent(message.id) + "/consume",
        { method:"POST", cache:"no-store", signal:controller.signal });
      onConsumed(message);
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      controller.url = URL.createObjectURL(blob);
      setSrc(controller.url);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason.message);
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }
  return <Modal title={t("Visualização única")} onClose={onClose} className="chat-studio">
    {src ? <Preview src={src} label={t(describe[kind])} kind={kind} onEnded={onClose} />
      : error ? <p role="alert">{error}</p> : <>
        <p>{t("O acesso termina ao abrir, mesmo se a conexão cair. Não será possível pedir outra cópia.")}</p>
        <button type="button" className="primary" disabled={loading} onClick={consume}>
          {loading ? t("Abrindo…") : t("Abrir agora")}</button>
      </>}
  </Modal>;
}

export function CaptureButton({ camera, ...props }) {
  const { t } = useLanguage();
  return <button type="button" className="chat-capture" aria-label={camera ? t("Câmera e galeria") : t("Gravar áudio")} {...props}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {camera ? <><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></> :
        <><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6"/></>}
    </svg>
  </button>;
}

export function ChatStudio({ ModeModal, mode, text, onClose, onRecord, onSend, onProtectedMedia }) {
  const { t } = useLanguage();
  const video = useRef(null), photo = useRef(null), stream = useRef(null), recorder = useRef(null);
  const active = useRef(0);
  const [phase,setPhase] = useState("opening");
  const [frameReady,setFrameReady] = useState(false);
  const [facing,setFacing] = useState("environment");
  const [duration,setDuration] = useState(0);
  const [media,setMedia] = useState(null);
  const [caption,setCaption] = useState(text);
  const [once,setOnce] = useState(false);
  const [error,setError] = useState("");
  const camera = mode === "camera";
  const protectedPhoto = camera && !!onProtectedMedia;
  const kind = media?.type.split("/")[0];
  const [src,setSrc] = useState("");
  const recording = ["recording","paused"].includes(phase);

  useEffect(() => {
    if (!media) return;
    const url = URL.createObjectURL(media);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  },[media]);
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setDuration((n) => n+1),1000);
    return () => clearInterval(timer);
  },[phase]);
  const maxSeconds = onProtectedMedia ? protectedSeconds : 300;
  useEffect(() => { if (duration >= maxSeconds && recording) finish(); },[duration, maxSeconds]);
  useEffect(() => {
    if (!onProtectedMedia) return;
    const hide = () => {
      if (document.hidden && !media) {
        closeDevice();
        onClose();
      }
    };
    document.addEventListener("visibilitychange",hide);
    return () => document.removeEventListener("visibilitychange",hide);
  }, [onProtectedMedia,media,onClose]);
  useEffect(() => {
    start(camera ? "photo" : "audio",facing);
    return closeDevice;
  },[]);
  function closeDevice() {
    active.current++;
    const current = recorder.current;
    if (current && current.state !== "inactive") current.stop();
    recorder.current = null;
    end(stream.current);
    stream.current = null;
    onRecord(false);
  }
  function select(file) {
    if (!file) return;
    closeDevice();
    if (file.size > limit || !file.size || !/^(image|video|audio)\//.test(file.type)) {
      setPhase("error");
      setError("Selecione uma mídia de até 10 MB. Use Anexar para documentos e arquivos maiores.");
      return;
    }
    setError("");
    setMedia(file);
    setPhase("review");
  }
  async function start(type,direction) {
    closeDevice();
    setMedia(null);
    setSrc("");
    setFrameReady(false);
    setPhase("opening");
    setError("");
    setDuration(0);
    setFacing(direction);
    const attempt = active.current;
    try {
      const current = await navigator.mediaDevices.getUserMedia({
        audio: type !== "photo",
        video: camera ? { facingMode:{ ideal: direction },width:{ ideal:1280 },height:{ ideal:720 } } : false,
      });
      if (attempt !== active.current) { end(current); return; }
      stream.current = current;
      if (camera) video.current.srcObject = current;
      if (type === "photo") { setPhase("camera"); return; }
      const handle = new MediaRecorder(current, { audioBitsPerSecond:64000,videoBitsPerSecond:900000 });
      recorder.current = handle;
      const chunks = [];
      let size = 0;
      handle.ondataavailable = (event) => {
        if (attempt !== active.current || !event.data.size) return;
        chunks.push(event.data);
        size += event.data.size;
        if (size >= limit - 512*1024 && handle.state === "recording") finish();
      };
      handle.onerror = () => {
        if (attempt !== active.current) return;
        closeDevice();
        setPhase("error");
        setError("Gravação interrompida pelo dispositivo.");
      };
      handle.onstop = async () => {
        if (attempt !== active.current) return;
        const mime = (handle.mimeType || chunks[0]?.type || "").split(";")[0];
        const filename = (camera ? "video" : "audio") + "." + (mime.split("/")[1] || "webm");
        const file = new File(chunks,filename,{type:mime});
        if (!onProtectedMedia) return select(file);
        end(current);
        stream.current = null;
        setPhase("finishing");
        try {
          const voice = await protectedVoice(file);
          if (attempt === active.current) select(voice);
        } catch {
          if (attempt !== active.current) return;
          closeDevice();
          setPhase("error");
          setError("Não foi possível preparar o áudio protegido. Tente uma gravação mais curta ou anexe um WAV.");
        }
      };
      handle.start(500);
      setPhase("recording");
      onRecord(!camera);
    } catch {
      if (attempt !== active.current) return;
      closeDevice();
      setPhase("error");
      setError("Não foi possível iniciar a captura. Verifique as permissões, o HTTPS e o suporte do navegador.");
    }
  }
  function finish() {
    if (recorder.current && recorder.current.state !== "inactive") {
      setPhase("finishing");
      recorder.current.stop();
      onRecord(false);
    }
  }
  function pause() {
    const handle = recorder.current;
    if (handle.state === "paused") { handle.resume(); setPhase("recording"); onRecord(!camera); }
    else if (handle.state === "recording") { handle.pause(); setPhase("paused"); onRecord(false); }
  }
  function snapshot(crop) {
    const source = crop ? photo.current : video.current;
    if (!source) return;
    const w = crop ? source.naturalWidth : source.videoWidth;
    const h = crop ? source.naturalHeight : source.videoHeight;
    if (!w || !h) { setError("Aguarde a imagem aparecer."); return; }
    const attempt = active.current;
    const frame = document.createElement("canvas");
    const side = Math.min(w,h);
    // Bound both canvas memory and the signed attachment for protected captures.
    const scale = protectedPhoto ? Math.min(1,720 / Math.max(w,h)) : 1;
    frame.width = crop ? Math.min(1920,side) : Math.max(1,Math.round(w*scale));
    frame.height = crop ? frame.width : Math.max(1,Math.round(h*scale));
    const ctx = frame.getContext("2d");
    if (crop) ctx.drawImage(source,(w-side)/2,(h-side)/2,side,side,0,0,frame.width,frame.height);
    else ctx.drawImage(source,0,0,frame.width,frame.height);
    frame.toBlob((blob) => {
      if (attempt !== active.current) return;
      if (blob) select(new File([blob],"foto.jpg",{type:"image/jpeg"}));
      else setError("Não foi possível criar a imagem.");
    },"image/jpeg",protectedPhoto ? 0.84 : 0.92);
  }
  return <ModeModal title={protectedPhoto ? t("Câmera protegida") : camera ? t("Câmera e galeria") : t("Mensagem de voz")} onClose={onClose} className="chat-studio">
    {error && <p role="alert">{t(error)}</p>}
    {protectedPhoto && <small>{t("A foto fica neste aparelho até você assinar e enviar. O lado maior terá até 720 pixels.")}</small>}
    {onProtectedMedia && !camera && <small>{t("Até 9 segundos. A gravação fica neste aparelho até você assinar e enviar.")}</small>}
    {onProtectedMedia && phase === "finishing" && <p role="status">{t("Preparando áudio…")}</p>}
    {phase === "opening" && <p role="status">{t("Aguardando acesso ao dispositivo…")}</p>}
    {camera && !media && phase !== "error" && <video muted playsInline autoPlay ref={video} aria-label={t("Câmera")}
      onLoadedData={({currentTarget: el}) => {
        if (stream.current && el.srcObject === stream.current && el.videoWidth && el.videoHeight)
          setFrameReady(true);
      }} />}
    {phase === "camera" && <div className="chat-tool-row">
      <button type="button" className="secondary" onClick={() => start("photo",facing === "environment" ? "user" : "environment")}>{t("Alternar câmera")}</button>
      <button type="button" className="primary" disabled={!frameReady} onClick={() => snapshot(false)}>{t("Fotografar")}</button>
      {!protectedPhoto && <button type="button" className="secondary" onClick={() => start("video",facing)}>{t("Gravar vídeo com som")}</button>}
    </div>}
    {recording && <div className="chat-tool-row">
      <span><span role="status">{phase === "paused" ? t("Pausada") : t("Gravando")}</span> · <span role="timer">{duration}s</span></span>
      <button type="button" className="secondary" onClick={pause}>{phase === "paused" ? t("Retomar") : t("Pausar")}</button>
      <button type="button" className="primary" onClick={finish}>{t("Parar e revisar")}</button>
    </div>}
    {!onProtectedMedia && !recording && camera && !media && <label>{t("Escolher da galeria")}
      <input type="file" accept="image/*,video/*" onChange={(e) => select(e.target.files?.[0])}/>
    </label>}
    {media && <>
      {src && <Preview key={src} src={src} kind={kind} label={t("Revisar gravação ou mídia")} imageRef={photo} />}
      {kind === "image" && <button type="button" className="secondary" onClick={() => snapshot(true)}>{media.type === "image/gif" ? t("Recortar como foto estática") : t("Recortar quadrado central")}</button>}
      {onProtectedMedia ? <button type="button" className="primary" onClick={() => onProtectedMedia(media)}>
        {camera ? t("Usar esta foto") : t("Usar esta gravação")}
      </button> : <>
      <label>{t("Legenda")}<input maxLength={5000} value={caption} onChange={(e) => setCaption(e.target.value)}/></label>
      <label className="chat-option-check"><input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)}/>
        {t("Visualização única")}</label>
      <small>{once ? t("Só a mídia expira, ao abrir ou após 24 h. A legenda fica na conversa. Capturas e cópias externas continuam possíveis.")
        : t("A mídia ficará também na sua biblioteca privada.")}</small>
      <button type="button" className="primary" onClick={() => onSend({
        deviceFile: media,name:media.name,size:media.size,key:uploadKey(),once,
      },caption)}>{once ? t("Enviar uma vez") : t("Enviar mídia")}</button>
      </>}
    </>}
    {(media || phase === "error") && <button type="button" className="secondary"
      onClick={() => start(camera ? "photo" : "audio", facing)}>{t("Tentar novamente")}</button>}
    <button type="button" className="secondary" onClick={onClose}>{t("Cancelar")}</button>
  </ModeModal>;
}

export function TranscribeSentAudio({messageId}) {
  const {t}=useLanguage();
  const [config,setConfig]=useState(null);
  const [result,setResult]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function run(send){
    if(active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    setError("");
    try {
      const options={signal:controller.signal,cache:"no-store"};
      if(send){
        const data=await api("/assistant",{...options,method:"POST",
          body:JSON.stringify({operation:"transcribe",messageId,provider:config.origin,consent:true})});
        if(!controller.signal.aborted) setResult(data.answer);
      }else{
        const data=await api("/assistant/audio",options);
        if(!controller.signal.aborted) setConfig(data);
      }
    }catch(e){
      if(!controller.signal.aborted) setError(e.status ? e.message : <StatusLabel label="Conexão interrompida. Confira a cota antes de reenviar." />);
    }finally{
      if(!controller.signal.aborted){
        active.current=null;
        setBusy(false);
        if(send) setConfig(null);
      }
    }
  }
  function close(){
    active.current?.abort();
    active.current=null;
    setBusy(false);setResult("");setError("");setConfig(null);
  }
  return <details className="chat-transcription" onToggle={e=>e.currentTarget.open?run(false):close()}>
    <summary>{t("Transcrever meu áudio")}</summary>
    {busy && <p role="status">{t("Consultando ROOT AI…")}</p>}
    {error && <p role="alert">{error}</p>}
    {result && <p role="status">{result}</p>}
    {!busy && config && (config.enabled ? <>
      <p>{t("O áudio completo será enviado a")} {config.origin}. {t("Consome uma solicitação. A transcrição não fica no seu histórico.")}</p>
      <button type="button" className="chat-attachment-download" onClick={()=>run(true)}>{t("Autorizar e transcrever")}</button>
    </> : <p>{t("Transcrição indisponível neste servidor.")}</p>)}
  </details>;
}
