import { MediaLabel, useMediaLanguage } from "./media-english.js";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { useMediaSource, useNearViewport, usePoster } from "./media-stream.js";
import "./media.css";

const useLessData = () => localStorage.getItem("dt_save_data") === "1" ||
  (localStorage.getItem("dt_save_data") === null && navigator.connection?.saveData === true);

export function ProtectedVideo(props) {
  // Remount before the first frame so playback, notices and time never cross files.
  return <VideoPlayer key={props.file.id} {...props} />;
}

function VideoPlayer({ file, active = true, autoPlay = false, muted = true, loop = true, retry = false, onFinish }) {
  const { t, locale } = useMediaLanguage();
  const [attempt, setAttempt] = useState(0), [rate, setRate] = useState(1);
  const [saving, setSaving] = useState(useLessData), [quality, setQuality] = useState(null);
  const [notice, setNotice] = useState("");
  const video = useRef(null), container = useRef(null), last = useRef(0), currentTime = useRef(null);
  const [floating,setFloating] = useState(false);
  const near = useNearViewport(container, active) || (active && floating);
  const play = near && active && autoPlay && !saving;
  const { source, error, setError } = useMediaSource(file, near, attempt);
  const poster = usePoster(container, file.streamable && !saving ? file : null);
  const compact = source?.compact && (quality ?? saving);
  const src = source?.url && source.url + (compact ? "?quality=360" : "");
  const base = "/files/" + encodeURIComponent(file.id);

  // Install listeners in the same commit as the controls. An immediate
  // picture-in-picture transition can otherwise precede the passive effect.
  useLayoutEffect(() => {
    const element = video.current;
    if (!element || !src) return;
    if (play) element.play()?.catch(() => {});
    const pauseWhenHidden = () => { if (document.hidden && document.pictureInPictureElement !== element) element.pause(); };
    const enter = () => setFloating(true);
    const leave = () => {
      setFloating(false);
      // Some WebViews clear pictureInPictureElement after emitting leave.
      if (document.hidden) element.pause();
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    element.addEventListener("enterpictureinpicture", enter);
    element.addEventListener("leavepictureinpicture", leave);
    return () => {
      if (!element.paused) element.pause();
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      element.removeEventListener("enterpictureinpicture", enter);
      element.removeEventListener("leavepictureinpicture", leave);
    };
  }, [src, play]);

  function remember(element, force = false) {
    if (!element || !file.streamable || !element.currentTime || !Number.isFinite(element.currentTime)) return;
    currentTime.current = element.ended ? 0 : element.currentTime;
    if (!force && Date.now() - last.current < 15_000) return;
    last.current = Date.now();
    api(base + "/progress", { method: "PUT", body: JSON.stringify({ position: currentTime.current }) })
      .catch(() => setNotice(<MediaLabel label="Não foi possível salvar a posição." />));
  }
  function ready(element) {
    const time = currentTime.current ?? source?.position;
    if (time > 1 && time < element.duration - 1) element.currentTime = time;
    element.playbackRate = rate;
  }
  async function toggleWindow() {
    try {
      if (document.pictureInPictureElement === video.current) await document.exitPictureInPicture();
      else await video.current.requestPictureInPicture();
    } catch { setNotice(<MediaLabel label="Janela flutuante indisponível neste dispositivo." />); }
  }

  return <div className="post-video" ref={container}>
    {src ? <>
      <video ref={video} src={src} poster={poster || undefined} controls playsInline loop={loop} muted={muted} autoPlay={play}
        preload={saving ? "none" : play ? "auto" : "metadata"} aria-label={file.name}
        onLoadedMetadata={(e) => ready(e.currentTarget)}
        onTimeUpdate={(e) => { if (!e.currentTarget.paused) remember(e.currentTarget); }}
        onPause={(e) => remember(e.currentTarget, true)}
        onEnded={(e) => { remember(e.currentTarget, true); onFinish?.(); }}
        onError={() => setError(<MediaLabel label="Não foi possível reproduzir este vídeo. Verifique a conexão ou o formato." />)}>
        {source.captions && <track kind="captions" src={source.url + "/captions"} srcLang="pt" label={t("Português")} default />}
      </video>
      <details className="media-options">
        <summary>{t("Reprodução")}</summary>
        <div>
          {source.views != null && <small>{source.views} {t("espectadores únicos")}</small>}
          <label>{t("Velocidade")}
            <select value={rate} onChange={(e) => {
              const next = Number(e.target.value);
              setRate(next); video.current.playbackRate = next;
            }}>{[0.5,1,1.25,1.5,2].map((v) => <option value={v} key={v}>{v.toLocaleString(locale)}×</option>)}</select>
          </label>
          {source.compact && <label>{t("Qualidade")}
            <select value={compact ? "360" : "original"} onChange={(e) => setQuality(e.target.value === "360")}>
              <option value="original">Original</option><option value="360">{t("Até 360p")}</option>
            </select>
          </label>}
          <label><input type="checkbox" checked={saving} onChange={(e) => {
            const value = e.target.checked;
            setSaving(value); setQuality(null); localStorage.setItem("dt_save_data", value ? "1" : "0");
            if (value) video.current.pause();
          }} /> {t("Economizar dados")}</label>
          {document.pictureInPictureEnabled && <button type="button" className="secondary" onClick={toggleWindow}>{t("Janela flutuante")}</button>}
          {file.streamable && <button type="button" className="secondary" onClick={async () => {
            const title = window.prompt(t("Nome da playlist"), t("Assistir depois"));
            if (!title) return;
            try {
              await api("/video-collections/" + file.id,{ method:"PUT", body:JSON.stringify({title,add:true}) });
              setNotice(<><MediaLabel label="Vídeo salvo em " />{title}.</>);
            } catch (e) { setNotice(e.message); }
          }}>{t("Adicionar à playlist")}</button>}
          {source.owner && source.cover && <button type="button" className="secondary" onClick={async () => {
            try {
              await api(base + "/cover", { method: "PUT", body: JSON.stringify({ second: video.current.currentTime }) });
              setNotice(<MediaLabel label="Capa solicitada. Reabra o vídeo para conferir." />);
            } catch (e) { setNotice(e.message); }
          }}>{t("Usar quadro atual como capa")}</button>}
          {notice && <small role="status">{notice}</small>}
        </div>
      </details>
    </> : !error && <p role="status">{t("Carregando vídeo…")}</p>}
    {error && <p role="alert">{error} {(retry || file.streamable) && <button className="secondary" type="button"
      onClick={() => setAttempt((value) => value + 1)}>{t("Tentar novamente")}</button>}</p>}
  </div>;
}

function VideoCollections() {
  const { t } = useMediaLanguage();
  const [rows, setRows] = useState([]), [collection, setCollection] = useState("");
  const [active, setActive] = useState(-1), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [suggestions, setSuggestions] = useState([]);
  const names = [...new Set(rows.map((row) => row.collection))];
  const clips = collection ? rows.filter((row) => row.collection === collection) : suggestions;
  const video = clips[active];
  async function load() {
    setError(""); setBusy(true);
    try {
      const [saved, recommended] = await Promise.all([api("/video-collections"),api("/video-suggestions")]);
      setRows(saved); setSuggestions(recommended);
      setCollection((value) => saved.some((row) => row.collection === value) ? value : "");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function remove() {
    try {
      await api("/video-collections/" + video.id, { method:"PUT", body:JSON.stringify({ title:collection, add:false }) });
      setActive(-1); await load();
    } catch (e) { setError(e.message); }
  }
  return <details className="play-history" onToggle={(event) => {
    if (event.currentTarget.open) load(); else setActive(-1);
  }}>
    <summary>{t("Playlists e recomendações")}</summary>
    {error && <p role="alert">{error}</p>}
    <label>{t("Lista de reprodução")} <select value={collection} onChange={(e) => {
      setActive(-1); setCollection(e.target.value);
    }}>
      <option value="">{t("Sugestões")}</option>
      {names.map((name) => <option key={name}>{name}</option>)}
    </select></label>
    <button className="secondary" disabled={busy} onClick={() => { setActive(-1); load(); }}>{t("Atualizar listas")}</button>
    {!collection && <p>{t("Vídeos ainda não vistos, com prioridade para seus temas e perfis seguidos.")}</p>}
    {video && <ProtectedVideo file={video} key={video.id} muted={false} loop={false} retry autoPlay
      onFinish={() => { if (active + 1 < clips.length) setActive(active + 1); }} />}
    {video && collection && <button className="secondary" onClick={remove}>{t("Retirar da playlist")}</button>}
    {busy ? <p role="status">{t("Carregando…")}</p> : !clips.length ? <p>{t("Nenhum vídeo disponível.")}</p> :
      <div>{clips.map((row,i) => <button className="secondary" key={row.id} aria-pressed={active === i}
        onClick={() => setActive(i)}>{row.username && "@" + row.username + " · "}{row.name}</button>)}</div>}
  </details>;
}

function PlaybackHistory() {
  const { t } = useMediaLanguage();
  const [history, setHistory] = useState(null), [selected, setSelected] = useState(null), [error, setError] = useState("");
  const load = async () => {
    setError("");
    try { setHistory(await api("/video-history")); }
    catch (e) { setError(e.message); }
  };
  return <details className="play-history" onToggle={(e) => {
    if (e.currentTarget.open) load(); else setSelected(null);
  }}>
    <summary>{t("Continuar assistindo")}</summary>
    {error && <p role="alert">{error}</p>}
    {selected && <ProtectedVideo file={selected} key={selected.id} muted={false} loop={false} retry />}
    {history?.length ? <>
      <div>{history.map((file) => <button key={file.id} className="secondary" onClick={() => setSelected(file)}>
        {file.name} · {Math.floor(file.position)}s</button>)}</div>
      <button className="secondary" onClick={async () => {
        if (!window.confirm(t("Apagar o histórico e as posições salvas?"))) return;
        try { setSelected(null); await api("/video-history", { method: "DELETE" }); setHistory([]); }
        catch (e) { setError(e.message); }
      }}>{t("Limpar histórico")}</button></> : history && <p>{t("Nenhum vídeo recente.")}</p>}
  </details>;
}

function VideoUpload({ onPublished, onFlash }) {
  const { t } = useMediaLanguage();
  const [file, setFile] = useState(null), [caption, setCaption] = useState(""),
    [visibility, setVisibility] = useState("public"), [busy, setBusy] = useState(false);
  const input = useRef(null), uploaded = useRef(null);
  const publish = async (e) => {
    e.preventDefault();
    if (!file || busy) return;
    if (!file.type.startsWith("video/")) return onFlash(t("Selecione um vídeo."));
    if (file.size > 50 * 1024 * 1024) return onFlash(t("O limite é de 50 MB por vídeo."));
    setBusy(true);
    try {
      if (!uploaded.current) {
        const body = new FormData(); body.append("file", file); body.append("visibility", visibility);
        uploaded.current = await api("/files/upload", { method: "POST", body });
      }
      // Reuse an uploaded file if publishing fails, avoiding duplicate uploads.
      if (uploaded.current.visibility !== visibility)
        uploaded.current = await api(`/files/${uploaded.current.id}`, { method: "PATCH", body: JSON.stringify({ visibility }) });
      await api("/posts", { method: "POST", body: JSON.stringify({ content: caption, fileId: uploaded.current.id }) });
      setFile(null); setCaption(""); uploaded.current = null;
      if (input.current) input.current.value = "";
      onFlash(t("Vídeo publicado.")); onPublished();
    } catch (e) { onFlash(e.message); }
    finally { setBusy(false); }
  };
  return <form className="card video-upload" onSubmit={publish}><fieldset disabled={busy}>
    <label>{t("Vídeo (até 50 MB)")}<input ref={input} type="file" accept="video/*" required onChange={(e) => { setFile(e.target.files?.[0] || null); uploaded.current = null; }} /></label>
    <label>{t("Legenda")}<textarea value={caption} maxLength={5000} onChange={(e) => setCaption(e.target.value)} placeholder={t("Conte algo sobre seu vídeo…")} /></label>
    <label>{t("Quem pode assistir")}<select value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="public">{t("Todos com acesso ao seu perfil")}</option><option value="followers">{t("Seguidores com acesso ao seu perfil")}</option><option value="private">{t("Somente eu")}</option></select></label>
    <button className="primary" disabled={!file}>{busy ? t("Publicando…") : t("Publicar vídeo")}</button>
  </fieldset></form>;
}

export default function Videos({ user, onFlash, onOpenProfile, PostComponent }) {
  const { t } = useMediaLanguage();
  const [posts, setPosts] = useState([]), [index, setIndex] = useState(0), [nextOffset, setNextOffset] = useState(null),
    [loading, setLoading] = useState(true), [moreBusy, setMoreBusy] = useState(false), [error, setError] = useState(""),
    [uploadOpen, setUploadOpen] = useState(false), [revision, setRevision] = useState(0);
  const controller = useRef(null), fetching = useRef(false), touch = useRef(null), lastWheel = useRef(0);
  useEffect(() => {
    const current = new AbortController(); controller.current = current; fetching.current = false;
    setLoading(true); setPosts([]); setIndex(0); setNextOffset(null); setError(""); setMoreBusy(false);
    api("/videos", { signal: current.signal }).then((data) => {
      if (!current.signal.aborted) { setPosts(data.posts); setNextOffset(data.nextOffset); }
    }).catch((e) => { if (!current.signal.aborted) setError(e.message); })
      .finally(() => { if (!current.signal.aborted) setLoading(false); });
    return () => current.abort();
  }, [revision]);
  const loadMore = async () => {
    if (fetching.current || nextOffset === null || controller.current?.signal.aborted) return;
    const signal = controller.current.signal;
    fetching.current = true; setMoreBusy(true); setError("");
    try {
      const data = await api(`/videos?offset=${nextOffset}`, { signal });
      if (!signal.aborted) {
        setPosts((rows) => [...rows, ...data.posts.filter((p) => !rows.some((row) => row.id === p.id))]);
        setNextOffset(data.nextOffset);
      }
    } catch (e) { if (!signal.aborted) setError(e.message); }
    finally { if (!signal.aborted) { fetching.current = false; setMoreBusy(false); } }
  };
  useEffect(() => { if (!loading && !error && index >= posts.length - 2) loadMore(); }, [index, nextOffset, loading]);
  const move = (delta) => setIndex((value) => Math.max(0, Math.min(posts.length - 1, value + delta)));
  const remove = (postId) => {
    setPosts((rows) => rows.filter((p) => p.id !== postId));
    setIndex((value) => Math.max(0, Math.min(value, posts.length - 2)));
    // Deletions shift the server's offset, so refresh the list and its cursor.
    setRevision((value) => value + 1);
  };
  return <>
    <div className="page-title"><div><div className="eyebrow">{t("DA COMUNIDADE")}</div><h1>{t("Vídeos")}</h1></div><button className="primary" onClick={() => setUploadOpen(!uploadOpen)}>{uploadOpen ? t("Fechar envio") : t("＋ Publicar vídeo")}</button></div>
    {uploadOpen && <VideoUpload onFlash={onFlash} onPublished={() => { setUploadOpen(false); setRevision((n) => n + 1); }} />}
    <PlaybackHistory />
    <VideoCollections />
    <p className="video-hint">{t("Deslize para cima ou para baixo, use a roda do mouse ou as setas para trocar de vídeo. Ative o som no player.")}</p>
    {error && <div className="error" role="alert">{error} <button onClick={() => posts.length ? loadMore() : setRevision((n) => n + 1)}>{t("Tentar novamente")}</button></div>}
    {loading ? <div className="empty">{t("Carregando vídeos…")}</div> : posts.length ? <div className="video-viewer" tabIndex={0} aria-label={t("Navegação de vídeos")}
      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); } }}
      onTouchStart={(e) => { touch.current = e.target.closest(".post-video") ? e.changedTouches[0].clientY : null; }}
      onTouchEnd={(e) => { if (touch.current === null) return; const delta = touch.current - e.changedTouches[0].clientY; touch.current = null; if (Math.abs(delta) > 60) move(delta > 0 ? 1 : -1); }}
      onWheel={(e) => { if (!e.target.closest(".post-video") || Math.abs(e.deltaY) < 25 || Date.now() - lastWheel.current < 650) return; lastWheel.current = Date.now(); move(e.deltaY > 0 ? 1 : -1); }}>
      <PostComponent key={posts[index].id} post={posts[index]} currentUserId={user.id} videoMode onFlash={onFlash} onOpenProfile={onOpenProfile} onDelete={() => remove(posts[index].id)}
        onUpdate={(patch) => { const postId = posts[index].id; setPosts((rows) => rows.map((p) => p.id === postId ? { ...p, ...patch } : p)); }} />
      <div className="video-navigation"><button className="secondary" aria-label={t("Vídeo anterior")} disabled={index === 0} onClick={() => move(-1)}>↑ {t("Anterior")}</button><span aria-live="polite">{index + 1} / {posts.length}{nextOffset !== null ? "+" : ""}</span><button className="secondary" aria-label={t("Próximo vídeo")} disabled={index >= posts.length - 1} onClick={() => move(1)}>↓ {t("Próximo")}</button>{moreBusy && <small>{t("Carregando mais…")}</small>}</div>
    </div> : <div className="empty">{t("Nenhum vídeo disponível. Publique o primeiro vídeo ou siga mais pessoas.")}</div>}
  </>;
}
