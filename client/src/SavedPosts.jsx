import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

function bookmarksPath(collection, before) {
  const params = new URLSearchParams();
  if (collection !== "all") params.set("collection", collection);
  if (before) params.set("before", before);
  return "/bookmarks" + (params.size ? `?${params}` : "");
}

function loadBookmarks(collection, before, query, signal) {
  if (!query) return api(bookmarksPath(collection, before), { signal });
  return api("/bookmarks/search", { method: "POST", signal, body: JSON.stringify({
    query, ...(collection !== "all" ? { collection } : {}), ...(before ? { before } : {}),
  }) });
}

function CollectionEditor({ Modal, entry, onClose, onSave, onDelete }) {
  const { t } = useLanguage();
  const [name, setName] = useState(entry.name || "");
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function finish(action) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={t(entry.id ? "Gerenciar coleção" : "Nova coleção")} onClose={onClose} busy={busy}>
      {deleting ? <>
        <p>{t("Excluir a coleção “")}{entry.name}{t("”? Os posts continuam em Salvos, sem coleção.")}</p>
        <button className="secondary" disabled={busy} onClick={() => setDeleting(false)}>{t("Voltar")}</button>
        <button className="primary" disabled={busy} onClick={() => finish(() => onDelete(entry.id))}>{t("Excluir só a coleção")}</button>
      </> : <form className="bookmark-collection-editor" onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) finish(() => onSave(entry.id, name.trim()));
      }}>
        <label>{t("Nome da coleção")}
          <input value={name} maxLength={42} required onChange={(event) => setName(event.target.value)} />
        </label>
        <button className="primary" disabled={busy || !name.trim()}>{t(entry.id ? "Salvar nome" : "Criar coleção")}</button>
        {entry.id && <button type="button" className="secondary" disabled={busy} onClick={() => { setDeleting(true); setError(""); }}>{t("Excluir coleção")}</button>}
      </form>}
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

export default function SavedPosts({ user, onFlash, onOpenProfile, PostComponent, Modal }) {
  const { t } = useLanguage();
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [collections, setCollections] = useState([]);
  const [collectionError, setCollectionError] = useState("");
  const [collectionAttempt, retryCollections] = useState(0);
  const [filter, setFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const searchInput = useRef(null);
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(false);
  const controller = useRef(null);
  const fetching = useRef(null);

  useEffect(() => {
    const request = new AbortController();
    setCollectionError("");
    api("/bookmark-collections", { signal: request.signal }).then((rows) => {
      if (!request.signal.aborted && Array.isArray(rows)) setCollections(rows);
    }).catch((failure) => {
      if (!request.signal.aborted) setCollectionError(failure.message);
    });
    return () => request.abort();
  }, [collectionAttempt]);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    fetching.current = null;
    setMoreBusy(false);
    setError("");
    setNext(null);
    setLoading(true);
    loadBookmarks(filter, null, searchQuery, request.signal).then((result) => {
      if (request.signal.aborted) return;
      setPosts(result.posts || []);
      setNext(result.nextCursor);
    }).catch((failure) => {
      if (!request.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [attempt, filter, searchQuery]);

  async function more() {
    const signal = controller.current?.signal;
    if (!nextCursor || fetching.current || !signal || signal.aborted) return;
    fetching.current = signal;
    setMoreBusy(true);
    setError("");
    try {
      const page = await loadBookmarks(filter, nextCursor, searchQuery, signal);
      if (signal.aborted) return;
      setPosts((items) => [...items, ...page.posts.filter((post) => !items.some((item) => item.id === post.id))]);
      setNext(page.nextCursor);
    } catch (failure) {
      if (!signal.aborted) setError(failure.message);
    } finally {
      if (fetching.current === signal) fetching.current = null;
      if (!signal.aborted) setMoreBusy(false);
    }
  }

  async function saveCollection(id, name) {
    const entry = await api(id ? `/bookmark-collections/${encodeURIComponent(id)}` : "/bookmark-collections",
      { method: id ? "PATCH" : "POST", body: JSON.stringify({ name }) });
    setCollections((rows) => [...rows.filter((row) => row.id !== entry.id), entry]
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));
    setEditing(null);
    onFlash(t(id ? "Nome da coleção atualizado." : "Coleção criada. Use o seletor abaixo de um post para guardá-lo nela."));
  }

  async function removeCollection(id) {
    await api(`/bookmark-collections/${encodeURIComponent(id)}`, { method: "DELETE" });
    setCollections((rows) => rows.filter((row) => row.id !== id));
    setPosts((rows) => rows.map((post) => post.collectionId === id ? { ...post, collectionId: null } : post));
    if (filter === id) setFilter("all");
    setEditing(null);
    onFlash(t("Coleção excluída. Os posts continuam em Salvos."));
  }

  async function assign(post, collectionId) {
    if (moving || moreBusy) return;
    const signal = controller.current?.signal;
    setMoving(true);
    try {
      const updated = await api(`/bookmarks/${encodeURIComponent(post.id)}/collection`, {
        method: "PUT", signal, body: JSON.stringify({ collectionId }),
      });
      if (signal?.aborted) return;
      const inView = filter === "all" || (filter === "unfiled" ? !updated.collectionId : filter === updated.collectionId);
      setPosts((rows) => inView ? rows.map((item) => item.id === post.id ? { ...item, ...updated } : item)
        : rows.filter((item) => item.id !== post.id));
      onFlash(t(updated.collectionId ? "Post movido para a coleção." : "Post sem coleção, mas ainda em Salvos."));
    } catch (reason) {
      if (!signal?.aborted) onFlash(reason.message);
    } finally {
      setMoving(false);
    }
  }

  const discard = (id) => setPosts((items) => items.filter((post) => post.id !== id));
  const selected = collections.find((collection) => collection.id === filter);
  return (
    <section className="saved-posts">
      <div className="page-title">
        <div><div className="eyebrow">{t("SÓ VOCÊ VÊ")}</div><h1>{t("Salvos")}</h1></div>
      </div>
      <div className="card bookmark-collections-bar">
        <label>{t("Ver coleção")}
          <select value={filter} disabled={moving} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">{t("Todos os salvos")}</option>
            <option value="unfiled">{t("Sem coleção")}</option>
            {collections.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <button className="secondary" onClick={() => setEditing({})} disabled={moving}>{t("Nova coleção")}</button>
        {selected && <button className="secondary" onClick={() => setEditing(selected)} disabled={moving}>{t("Gerenciar coleção")}</button>}
        {collectionError && <div className="error" role="alert">{collectionError}{" "}
          <button className="secondary" onClick={() => retryCollections((n) => n + 1)}>{t("Carregar coleções novamente")}</button>
        </div>}
      </div>
      <form className="card bookmark-search" role="search" aria-label={t("Busca nos salvos")} onSubmit={(event) => {
        event.preventDefault();
        const query = searchText.trim();
        if (!moving && Array.from(query).length >= 2) {
          if (query === searchQuery) setAttempt((current) => current + 1);
          else setSearchQuery(query);
        }
      }}>
        <label>{t("Buscar nos salvos")}
          <input ref={searchInput} type="search" maxLength={100} value={searchText}
            placeholder={t("Texto do post ou nome do autor")} onChange={(event) => setSearchText(event.target.value)} />
        </label>
        <button className="primary" disabled={moving || Array.from(searchText.trim()).length < 2}>{t("Buscar")}</button>
        {searchQuery && <button type="button" className="secondary" disabled={moving} onClick={() => {
          setSearchQuery("");
          setSearchText("");
          searchInput.current?.focus();
        }}>{t("Limpar busca")}</button>}
      </form>
      {searchQuery && <p className="bookmark-search-echo">{t("Busca por")} <b>“{searchQuery}”</b> {t("em")} {selected?.name || t(filter === "unfiled" ? "Sem coleção" : "Todos os salvos")}.</p>}
      {editing && <CollectionEditor Modal={Modal} entry={editing} onClose={() => setEditing(null)}
        onSave={saveCollection} onDelete={removeCollection} />}
      {loading ? <p className="empty" role="status">{t("Carregando salvos…")}</p> : (
        <>
          {error && (
            <div className="error" role="alert">
              {error} {!nextCursor && <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar novamente")}</button>}
            </div>
          )}
          {!posts.length && !error && (
            <div className="empty">{t(nextCursor ? "Nenhuma publicação nesta página."
              : searchQuery ? "Nenhuma publicação salva corresponde à busca."
              : filter !== "all" ? "Nenhum salvo neste filtro." : "Salve posts e vídeos para encontrar de novo aqui. Ninguém é avisado.")}</div>
          )}
          {posts.map((post) => (
            <div className="saved-collection-item" key={post.id}>
              {!!collections.length && <label className="bookmark-move">{t("Mover para coleção")}
                <select value={post.collectionId ?? ""} onChange={(event) => assign(post, event.target.value || null)} disabled={moving || moreBusy}>
                  <option value="">{t("Sem coleção")}</option>
                  {collections.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </label>}
              <PostComponent post={post} savedView currentUserId={user.id}
                onFlash={onFlash} onOpenProfile={onOpenProfile} onDelete={() => discard(post.id)}
                onUpdate={(patch) => {
                  if (patch.bookmarked === false) discard(post.id);
                  else setPosts((items) => items.map((item) => item.id === post.id ? { ...item, ...patch } : item));
                }} />
            </div>
          ))}
          {nextCursor && <button className="secondary" disabled={moreBusy || moving} onClick={more}>
            {t(moreBusy ? "Carregando…" : error ? "Tentar carregar mais" : "Carregar mais")}
          </button>}
        </>
      )}
    </section>
  );
}
