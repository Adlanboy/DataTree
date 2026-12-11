import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

export default function SavedPosts({ user, onFlash, onOpenProfile, PostComponent }) {
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const controller = useRef(null);
  const fetching = useRef(false);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setError("");
    setLoading(true);
    api("/bookmarks", { signal: request.signal }).then((result) => {
      if (request.signal.aborted) return;
      setPosts(result.posts);
      setNext(result.nextCursor);
    }).catch((failure) => {
      if (!request.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [attempt]);

  async function more() {
    const signal = controller.current?.signal;
    if (!nextCursor || fetching.current || !signal || signal.aborted) return;
    fetching.current = true;
    setMoreBusy(true);
    setError("");
    try {
      const page = await api(`/bookmarks?before=${encodeURIComponent(nextCursor)}`, { signal });
      if (signal.aborted) return;
      setPosts((items) => [...items, ...page.posts.filter((post) => !items.some((item) => item.id === post.id))]);
      setNext(page.nextCursor);
    } catch (failure) {
      if (!signal.aborted) setError(failure.message);
    } finally {
      fetching.current = false;
      if (!signal.aborted) setMoreBusy(false);
    }
  }

  const discard = (id) => setPosts((items) => items.filter((post) => post.id !== id));
  return (
    <section className="saved-posts">
      <div className="page-title">
        <div><div className="eyebrow">SÓ VOCÊ VÊ</div><h1>Salvos</h1></div>
      </div>
      {loading ? <p className="empty" role="status">Carregando salvos…</p> : (
        <>
          {error && (
            <div className="error" role="alert">
              {error} {!nextCursor && <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button>}
            </div>
          )}
          {!posts.length && !error && (
            <div className="empty">{nextCursor ? "Nenhuma publicação nesta página." : "Salve posts e vídeos para encontrar de novo aqui. Ninguém é avisado."}</div>
          )}
          {posts.map((post) => (
            <PostComponent key={post.id} post={post} savedView currentUserId={user.id}
              onFlash={onFlash} onOpenProfile={onOpenProfile} onDelete={() => discard(post.id)}
              onUpdate={(patch) => {
                if (patch.bookmarked === false) discard(post.id);
                else setPosts((items) => items.map((item) => item.id === post.id ? { ...item, ...patch } : item));
              }} />
          ))}
          {nextCursor && <button className="secondary" disabled={moreBusy} onClick={more}>
            {moreBusy ? "Carregando…" : error ? "Tentar carregar mais" : "Carregar mais"}
          </button>}
        </>
      )}
    </section>
  );
}
