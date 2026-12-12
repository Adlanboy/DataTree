import React, { useEffect, useRef, useState } from "react";
import { api, request } from "./api.js";

export function ProtectedVideo({ file, active = true, autoPlay = false, muted = true, loop = true, retry = false }) {
  const [src, setSrc] = useState(""), [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const video = useRef(null);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let objectUrl = "";
    setSrc(""); setError("");
    request(file.previewUrl, { signal: controller.signal, cache: "no-store" })
      .then((response) => response.blob()).then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob); setSrc(objectUrl);
      }).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [file.previewUrl, active, attempt]);
  useEffect(() => {
    const element = video.current;
    if (!element || !src) return;
    if (active && autoPlay) element.play()?.catch(() => {});
    const pauseWhenHidden = () => { if (document.hidden) element.pause(); };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => { element.pause(); document.removeEventListener("visibilitychange", pauseWhenHidden); };
  }, [src, active, autoPlay]);
  return <div className="post-video">
    {src ? <video ref={video} src={src} controls playsInline loop={loop} muted={muted} autoPlay={active && autoPlay}
      aria-label={file.name} onError={() => setError("Não foi possível reproduzir este vídeo. Tente um arquivo MP4 ou WebM compatível com seu navegador.")} />
      : !error && <p role="status">Carregando vídeo…</p>}
    {error && <p role="alert">{error} {retry && <button className="secondary" type="button"
      onClick={() => setAttempt((value) => value + 1)}>Tentar novamente</button>}</p>}
  </div>;
}

function VideoUpload({ onPublished, onFlash }) {
  const [file, setFile] = useState(null), [caption, setCaption] = useState(""),
    [visibility, setVisibility] = useState("public"), [busy, setBusy] = useState(false);
  const input = useRef(null), uploaded = useRef(null);
  const publish = async (e) => {
    e.preventDefault();
    if (!file || busy) return;
    if (!file.type.startsWith("video/")) return onFlash("Selecione um vídeo.");
    if (file.size > 50 * 1024 * 1024) return onFlash("O limite é de 50 MB por vídeo.");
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
      onFlash("Vídeo publicado."); onPublished();
    } catch (e) { onFlash(e.message); }
    finally { setBusy(false); }
  };
  return <form className="card video-upload" onSubmit={publish}><fieldset disabled={busy}>
    <label>Vídeo (até 50 MB)<input ref={input} type="file" accept="video/*" required onChange={(e) => { setFile(e.target.files?.[0] || null); uploaded.current = null; }} /></label>
    <label>Legenda<textarea value={caption} maxLength={5000} onChange={(e) => setCaption(e.target.value)} placeholder="Conte algo sobre seu vídeo…" /></label>
    <label>Quem pode assistir<select value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="public">Todos com acesso ao seu perfil</option><option value="followers">Seguidores com acesso ao seu perfil</option><option value="private">Somente eu</option></select></label>
    <button className="primary" disabled={!file}>{busy ? "Publicando…" : "Publicar vídeo"}</button>
  </fieldset></form>;
}

export default function Videos({ user, onFlash, onOpenProfile, PostComponent }) {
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
    <div className="page-title"><div><div className="eyebrow">DA COMUNIDADE</div><h1>Vídeos</h1></div><button className="primary" onClick={() => setUploadOpen(!uploadOpen)}>{uploadOpen ? "Fechar envio" : "＋ Publicar vídeo"}</button></div>
    {uploadOpen && <VideoUpload onFlash={onFlash} onPublished={() => { setUploadOpen(false); setRevision((n) => n + 1); }} />}
    <p className="video-hint">Deslize para cima ou para baixo, use a roda do mouse ou as setas para trocar de vídeo. Ative o som no player.</p>
    {error && <div className="error" role="alert">{error} <button onClick={() => posts.length ? loadMore() : setRevision((n) => n + 1)}>Tentar novamente</button></div>}
    {loading ? <div className="empty">Carregando vídeos…</div> : posts.length ? <div className="video-viewer" tabIndex={0} aria-label="Navegação de vídeos"
      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); } }}
      onTouchStart={(e) => { touch.current = e.target.closest(".post-video") ? e.changedTouches[0].clientY : null; }}
      onTouchEnd={(e) => { if (touch.current === null) return; const delta = touch.current - e.changedTouches[0].clientY; touch.current = null; if (Math.abs(delta) > 60) move(delta > 0 ? 1 : -1); }}
      onWheel={(e) => { if (!e.target.closest(".post-video") || Math.abs(e.deltaY) < 25 || Date.now() - lastWheel.current < 650) return; lastWheel.current = Date.now(); move(e.deltaY > 0 ? 1 : -1); }}>
      <PostComponent key={posts[index].id} post={posts[index]} currentUserId={user.id} videoMode onFlash={onFlash} onOpenProfile={onOpenProfile} onDelete={() => remove(posts[index].id)}
        onUpdate={(patch) => { const postId = posts[index].id; setPosts((rows) => rows.map((p) => p.id === postId ? { ...p, ...patch } : p)); }} />
      <div className="video-navigation"><button className="secondary" aria-label="Vídeo anterior" disabled={index === 0} onClick={() => move(-1)}>↑ Anterior</button><span aria-live="polite">{index + 1} / {posts.length}{nextOffset !== null ? "+" : ""}</span><button className="secondary" aria-label="Próximo vídeo" disabled={index >= posts.length - 1} onClick={() => move(1)}>↓ Próximo</button>{moreBusy && <small>Carregando mais…</small>}</div>
    </div> : <div className="empty">Nenhum vídeo disponível. Publique o primeiro vídeo ou siga mais pessoas.</div>}
  </>;
}
