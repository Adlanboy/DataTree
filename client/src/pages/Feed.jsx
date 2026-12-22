import { Heart, MessageCircle } from "lucide-react";
import { useLanguage } from "../Locale.jsx";
import { PostActions, usePostActions } from "../Gestures.jsx";
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, request, downloadFile } from "../api.js";
import { TitleBadge } from "../Moderation.jsx";
import { ProtectedVideo } from "../Videos.jsx";
import { ReportDialog } from "../Reports.jsx";
import { createCommentSession } from "../comment-session.js";
import PostEdit from "../PostEdit.jsx";
import CommentThreads from "../CommentThreads.jsx";
import ImageAltField from "../ImageAltField.jsx";
import { ComposerOptions, FeedControls, Caption, useVisit } from "../FeedOptions.jsx";
import { Poll, Gallery, Byline, PostTools, CommentAttachment, fileAudience } from "../PostExtras.jsx";
import { DraftControls } from "../PostDraft.jsx";
import { fmtSize, fmtDate, browserIsOnline, ProtectedImage, Avatar, PageTitle, Modal } from "./Shared.jsx";

const CommentDraftContext = React.createContext(null);

async function fetchFeed(scope, signal, cursor) {
  const params = new URLSearchParams();
  if (scope !== "community") params.set("scope", scope);
  if (cursor) params.set("before", cursor);
  const response = await request(`/api/feed${params.size ? `?${params}` : ""}`, { signal });
  return { posts: await response.json(), next: response.headers.get("X-Next-Cursor"), head: response.headers.get("X-Feed-Head") };
}

function Feed({ user, onFlash, refresh, bump, onOpenProfile, scope, onScope, onExplore, composerRef, compose, guide, online }) {
  const { t } = useLanguage();
  const { text, fileId, imageAlt, publishing, draft, setText, chooseFile, setImageAlt, publish } = compose;
  const [posts, setPosts] = useState([]),
    [myFiles, setMyFiles] = useState([]),
    [loading, setLoading] = useState(true);
  const hasImage = myFiles.some((file) => file.id === fileId && file.type?.startsWith("image/"));
  const [loadedScope, setLoadedScope] = useState(null);
  const [next, setNext] = useState(null);
  const [head, setHead] = useState(null);
  const [changed, setChanged] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const active = useRef(null);
  const moreRequest = useRef(null);
  const hasCurrentPage = loadedScope === scope;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setLoading(true);
    setError("");
    setMoreBusy(false);
    setMoreError("");
    moreRequest.current = null;
    fetchFeed(scope, signal).then((page) => {
      if (signal.aborted) return;
      setPosts(page.posts);
      setNext(page.next);
      setHead(page.head);
      setChanged(false);
      setLoadedScope(scope);
    }).catch((e) => {
      if (!signal.aborted) setError(e.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [refresh, scope]);

  useEffect(() => {
    if (head === null || loadedScope !== scope || loading || error) return;
    const controller = new AbortController();
    let checking = false;
    async function check() {
      if (checking || !browserIsOnline() || document.visibilityState === "hidden" || controller.signal.aborted) return;
      checking = true;
      try {
        const suffix = scope === "community" ? "" : `?scope=${encodeURIComponent(scope)}`;
        const result = await api(`/feed/head${suffix}`, { signal: controller.signal });
        if (!controller.signal.aborted && typeof result.head === "string")
          setChanged(result.head !== head);
      } catch { /* A background check never interrupts drafting or reading. */ }
      finally { checking = false; }
    }
    const timer = setInterval(check, 30_000);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [head, loadedScope, loading, error, scope]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api("/files", { signal }).then((files) => {
      if (!signal.aborted) setMyFiles(files);
    }).catch((e) => {
      if (!signal.aborted) onFlash(e.message);
    });
    return () => controller.abort();
  }, [refresh]);

  async function more() {
    const signal = active.current?.signal;
    if (!hasCurrentPage || loading || !online || !next || !signal || signal.aborted || moreRequest.current) return;
    const current = Symbol();
    moreRequest.current = current;
    setMoreBusy(true);
    setMoreError("");
    try {
      const page = await fetchFeed(scope, signal, next);
      if (signal.aborted) return;
      setPosts((items) => [...items, ...page.posts.filter((p) => !items.some((row) => row.id === p.id))]);
      setNext(page.next);
    } catch (e) {
      if (!signal.aborted) setMoreError(e.message);
    } finally {
      if (moreRequest.current === current) {
        moreRequest.current = null;
        if (!signal.aborted) setMoreBusy(false);
      }
    }
  }

  return (
    <>
      <PageTitle kicker="REDE" title="Seu feed">
        <button
          className="primary"
          disabled={!online || publishing || draft.working || draft.stale || (!text.trim() && !fileId)}
          onClick={() => { if (browserIsOnline()) publish(bump); }}
        >
          {publishing ? t("Publicando…") : compose.options.schedule ? t("Agendar") : compose.options.story ? t("Publicar story") : t("Publicar")}
        </button>
      </PageTitle>
      {guide}
      <div className="feed-grid">
        <div>
          <div className="composer">
            <Avatar user={user} />
            <textarea
              ref={composerRef}
              maxLength={5000}
              disabled={publishing}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("Compartilhe algo com sua rede…")}
            />
            <div className="composer-bottom">
              <label className="select-file">
                ＋ {t("Anexar arquivo")}
                <select
                  disabled={publishing}
                  value={fileId}
                  onChange={(e) => chooseFile(e.target.value)}
                >
                  <option value="">{t("Sem arquivo")}</option>
                  {myFiles.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <span>{text.length}/5000</span>
            </div>
            {hasImage && <ImageAltField value={imageAlt} onChange={setImageAlt} disabled={publishing || draft.working} />}
            <ComposerOptions compose={compose} files={myFiles} hasImage={hasImage} />
            <DraftControls state={draft} canSave={!!(text.trim() || fileId)} publishing={publishing} online={online} />
          </div>
          <FeedControls scope={scope} onScope={onScope} bump={bump} online={online} onFlash={onFlash} />
          <div className="feed-refresh">
            <p role="status">{loading && hasCurrentPage ? t("Atualizando feed…")
              : changed && hasCurrentPage && !error ? t("Há mudanças no topo do Feed.") : ""}</p>
            <button type="button" className="secondary" disabled={!online || loading} onClick={bump}>
              {t("Atualizar Feed")}
            </button>
          </div>
          {error && <div className="error" role="alert">
            {hasCurrentPage ? t("Não foi possível atualizar. O feed já carregado continua abaixo.") : error}{" "}
            <button type="button" className="secondary" disabled={!online || loading} onClick={bump}>{t("Tentar novamente")}</button>
          </div>}
          {!hasCurrentPage ? !error && (
            <div className="empty" role="status">{t("Carregando feed…")}</div>
          ) : posts.length ? (
            <>
              {posts.map((p) => (
                <Post key={p.id} post={p} currentUserId={user.id} onScope={onScope} scope={scope} refreshFeed={bump}
                  onHide={() => setPosts((rows) => rows.filter((row) => row.id !== p.id))}
                  onDelete={() => setPosts((rows) => rows.filter((row) => row.id !== p.id))}
                  onUpdate={(patch) => setPosts((rows) => rows.map((row) => row.id === p.id ? { ...row, ...patch } : row))}
                  onFlash={onFlash} onOpenProfile={onOpenProfile} />
              ))}
              {moreError && <div className="error" role="alert">{moreError}</div>}
              {next && <button className="secondary feed-more" disabled={!online || loading || moreBusy} onClick={more}>
                {t(moreBusy ? "Carregando…" : moreError ? "Tentar carregar mais" : "Carregar mais")}
              </button>}
            </>
          ) : (
            <div className="empty feed-empty">
              <p>{scope === "following"
                ? t("As suas publicações e as das contas que você segue aparecem aqui.")
                : scope === "community" ? t("Seu feed está vazio. Publique algo ou explore pessoas.") : t("Nenhuma publicação nesta seleção.")}</p>
              {scope === "following" && <button className="secondary" onClick={onExplore}>{t("Encontrar pessoas")}</button>}
            </div>
          )}
        </div>
        <aside className="right-col">
          <div className="card mini-profile">
            <Avatar user={user} large />
            <b>{user.name}</b>
            <span>@{user.username}</span>
            <p>
              {user.bio || t("Complete seu perfil para aparecer melhor na rede.")}
            </p>
            <div className="stats">
              <strong>
                {user.followers || 0}
                <small>{t("seguidores")}</small>
              </strong>
              <strong>
                {user.following || 0}
                <small>{t("seguindo")}</small>
              </strong>
            </div>
          </div>
          <div className="card tip">
            <b>DataTree</b>
            <p>
              {t("Publique conteúdo e arquivos. Cada arquivo tem sua própria regra de acesso.")}
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

function Post({ post, onFlash, onScope, scope, onHide, refreshFeed, onOpenProfile, currentUserId, onDelete, onUpdate, videoMode = false, savedView = false, openComments = false, targetCommentId, targetCommentLabel, onTogglePin, pinBusy = false }) {
  const { t, locale } = useLanguage();
  const likeDescription = React.useId();
  const context = usePostActions(!videoMode);
  const article = useRef(null);
  const [revealed, setRevealed] = useState(false);
  const [patch, setPatch] = useState({});
  const [commentFile, setCommentFile] = useState("");
  const concealed = post.sensitive && !revealed;
  useVisit(post.id, article, !concealed && !["history","scheduled","archive","hidden"].includes(scope));
  useEffect(() => setPatch({}), [post.collaborator, post.hidden, post.highlight]);
  const state = { ...post, ...patch };
  const [liked, setLiked] = useState(post.liked),
    [likes, setLikes] = useState(post.likes),
    [comments, setComments] = useState([]);
  const localCommentSession = useMemo(createCommentSession, []);
  const commentSession = React.useContext(CommentDraftContext) || localCommentSession;
  const { text: comment, reply, sending, published } = useSyncExternalStore(
    commentSession.subscribe, () => commentSession.read(post.id),
  );
  const observedPublished = useRef(published);
  const setComment = (text) => commentSession.update(post.id, { text });
  const setReply = (reply) => commentSession.update(post.id, { reply });
  const [commentsReady, setCommentsReady] = useState(false);
  const commentInput = useRef(null);
  const [show, setShow] = useState(openComments),
    [liking, setLiking] = useState(false),
    [deleting, setDeleting] = useState(false),
    [count, setCount] = useState(post.comments);
  const [reposted, setReposted] = useState(!!post.reposted), [reposts, setReposts] = useState(post.reposts || 0),
    [reposting, setReposting] = useState(false), [removing, setRemoving] = useState(false),
    [removalReason, setRemovalReason] = useState("");
  const [bookmarked, setBookmarked] = useState(!!post.bookmarked);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [editingPost, setEditingPost] = useState(false);
  const [revision, setRevision] = useState(() => ({
    content: post.content, imageAlt: post.imageAlt, editedAt: post.editedAt, editVersion: post.editVersion,
  }));
  useEffect(() => setRevision({
    content: post.content, imageAlt: post.imageAlt, editedAt: post.editedAt, editVersion: post.editVersion,
  }), [post.content, post.imageAlt, post.editedAt, post.editVersion]);
  const isVideo = videoMode || post.file?.type?.startsWith("video/");
  const [reported, setReported] = useState(false);
  const commentsRequest = useRef(0);
  useEffect(() => setBookmarked(!!post.bookmarked), [post.bookmarked]);
  useEffect(
    () => () => {
      commentsRequest.current++;
    },
    [],
  );
  const refreshComments = async (signal) => {
    const current = ++commentsRequest.current;
    const rows = await api(`/posts/${post.id}/comments`, { signal });
    if (!signal?.aborted && current === commentsRequest.current) {
      setComments(rows);
      setCommentsReady(true);
      const total = rows.filter((row) => !row.deleted).length;
      setCount(total);
      onUpdate?.({ comments: total });
    }
  };
  useEffect(() => {
    const change = published - observedPublished.current;
    observedPublished.current = published;
    if (change <= 0) return;
    setCount((value) => value + change);
    if (!show) return;
    const controller = new AbortController();
    refreshComments(controller.signal).catch((error) => {
      if (!controller.signal.aborted) onFlash(error.message);
    });
    return () => controller.abort();
  }, [published, post.id]);
  useEffect(() => {
    if (!openComments) return;
    const controller = new AbortController();
    refreshComments(controller.signal).catch((error) => {
      if (!controller.signal.aborted) onFlash(error.message);
    });
    return () => controller.abort();
  }, [openComments, post.id]);
  useEffect(() => {
    setLiked(post.liked);
    setLikes(post.likes);
    setCount(post.comments);
    setReposted(!!post.reposted);
    setReposts(post.reposts || 0);
  }, [post.liked, post.likes, post.comments, post.reposted, post.reposts]);
  const like = async () => {
    if (liking) return;
    setLiking(true);
    try {
      const d = await api(`/posts/${post.id}/like`, {
        method: "POST",
      });
      setLiked(d.liked);
      setLikes(d.likes);
      onUpdate?.({ liked: d.liked, likes: d.likes });
    } catch (e) {
      onFlash(e.message);
    } finally {
      setLiking(false);
    }
  };
  const loadComments = async () => {
    setShow(!show);
    if (show) setCommentFile("");
    if (!show)
      try {
        await refreshComments();
      } catch (e) {
        onFlash(e.message);
      }
  };
  const sendComment = async () => {
    const attempt = commentSession.begin(post.id);
    if (!attempt) return;
    commentsRequest.current++;
    let success = false;
    try {
      await api(`/posts/${post.id}/comments`, {
        method: "POST",
        body: JSON.stringify({
          text: attempt.text,
          ...(commentFile ? { fileId: commentFile } : {}),
          ...(attempt.reply ? { parentId: attempt.reply.id } : {}),
        }),
      });
      success = true;
    } catch (e) {
      onFlash(e.message);
    } finally {
      if (success) setCommentFile("");
      commentSession.finish(post.id, attempt, success);
    }
  };
  const remove = async () => {
    if (deleting || !confirm(t("Excluir esta publicação?"))) return;
    setDeleting(true);
    try {
      await api(`/posts/${post.id}`, {
        method: "DELETE",
      });
      onDelete?.();
      onFlash(t("Publicação excluída."));
    } catch (e) {
      onFlash(e.message);
    } finally {
      setDeleting(false);
    }
  };
  const share = async () => {
    try {
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = "";
      url.searchParams.set("post", post.id);
      if (navigator.share) {
        await navigator.share({ title: `${t("Publicação de")} ${post.author.name}`, url: url.toString() });
        return;
      }
      if (!navigator.clipboard?.writeText)
        throw new Error(t("O navegador não permite copiar o link neste endereço."));
      await navigator.clipboard.writeText(url.toString());
      onFlash(t("Link copiado."));
    } catch (e) {
      if (e.name !== "AbortError") onFlash(e.message);
    }
  };
  const repost = async () => {
    if (reposting) return;
    setReposting(true);
    try {
      const data = await api(`/posts/${post.id}/repost`, { method: "POST" });
      setReposted(data.reposted); setReposts(data.reposts);
      onUpdate?.({ reposted: data.reposted, reposts: data.reposts });
      onFlash(t(data.reposted ? "Publicação repostada no feed." : "Repostagem desfeita."));
    } catch (e) { onFlash(e.message); }
    finally { setReposting(false); }
  };
  const toggleBookmark = async () => {
    if (savingBookmark) return;
    setSavingBookmark(true);
    try {
      const data = await api(`/posts/${encodeURIComponent(post.id)}/bookmark`, {
        method: bookmarked ? "DELETE" : "PUT",
      });
      setBookmarked(data.bookmarked);
      onUpdate?.({ bookmarked: data.bookmarked });
      onFlash(t(data.bookmarked ? "Adicionado aos seus Salvos." : "Removido dos seus Salvos."));
    } catch (error) {
      onFlash(error.message);
    } finally {
      setSavingBookmark(false);
    }
  };
  const bookmarkLabel = bookmarked ? t("Remover dos salvos") : t("Salvar publicação");
  const bookmarkButton = (
    <button className="post-bookmark" type="button" aria-pressed={bookmarked} aria-label={bookmarkLabel}
      disabled={savingBookmark} onClick={toggleBookmark}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
        <path d="M6 4h12v16l-6-4-6 4z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill={bookmarked ? "currentColor" : "none"} />
      </svg>
      {!videoMode && <span>{savedView && bookmarked ? t("Remover dos salvos") : bookmarked ? t("Salvo") : t("Salvar")}</span>}
    </button>
  );
  const reportButton = currentUserId && currentUserId !== post.author.id && (
    <button type="button" className="post-report" onClick={() => setReporting(true)} disabled={reported}
      aria-label={t(reported ? "Denúncia recebida" : "Denunciar publicação")}>
      {videoMode ? <span aria-hidden="true">⚑</span> : t(reported ? "Denúncia recebida" : "Denunciar")}
    </button>
  );
  const moderate = async (event) => {
    event.preventDefault();
    if (deleting || !removalReason.trim()) return;
    setDeleting(true);
    try {
      await api(`/moderation/posts/${post.id}/remove`, { method: "POST", body: JSON.stringify({ reason: removalReason }) });
      onDelete?.(); onFlash(t("Publicação removida pela moderação."));
    } catch (e) { onFlash(e.message); }
    finally { setDeleting(false); }
  };
  return (
    <article ref={article} {...context.handlers} className={`post${videoMode ? " video-post" : ""}`}>
      {context.open && <PostActions Modal={Modal} onClose={context.close} actions={[
        onOpenProfile && ["Ver perfil", () => onOpenProfile(post.author)],
        [bookmarkLabel, toggleBookmark, savingBookmark],
        ["Compartilhar", share],
        currentUserId === post.author.id && [isVideo ? t("Editar legenda") : t("Editar publicação"), () => setEditingPost(true)],
        reportButton && ["Denunciar publicação", () => setReporting(true), reported],
      ]} />}
      {(post.pinned || onTogglePin) && <div className="post-pin-controls">
        {post.pinned && <span className="profile-pin-badge"><span aria-hidden="true">◆ </span>{t("Fixada no perfil")}</span>}
        {onTogglePin && <button type="button" className="secondary" disabled={pinBusy} onClick={onTogglePin}>
          {t(post.pinned ? "Desafixar do perfil" : "Fixar no perfil")}
        </button>}
      </div>}
      <div className="post-head">
        <Avatar user={post.author} />
        <button
          className="post-author-link"
          onClick={() => onOpenProfile?.(post.author)}
        >
          <b>{post.author.name}</b>
          <span>
            @{post.author.username} · {fmtDate(post.createdAt, locale)}
            {revision.editedAt && <span className="post-edited"> · {t("Editada")}</span>}
          </span>
        </button>
        <TitleBadge title={post.author.title} />
        {videoMode && bookmarkButton}
        {videoMode && reportButton}
        {post.canRemove && <button className="more" onClick={() => setRemoving(!removing)}>{t("Derrubar")}</button>}
        {(currentUserId === post.author.id || (state.collaborator?.accepted && currentUserId === state.collaborator.id)) && (
          <button className="more post-edit-button" onClick={() => setEditingPost(true)}
            aria-label={isVideo ? t("Editar legenda") : t("Editar publicação")}>{t("Editar")}</button>
        )}
        {currentUserId === post.author.id && (
          <button
            className="more"
            aria-label={t("Excluir publicação")}
            disabled={deleting}
            onClick={remove}
          >
            {t("Excluir")}
          </button>
        )}
      </div>
      {editingPost && <PostEdit Modal={Modal} post={{ ...post, ...revision }} isVideo={isVideo}
        onClose={() => setEditingPost(false)} onSaved={(saved) => {
          setRevision(saved);
          onUpdate?.(saved);
          setEditingPost(false);
          onFlash(t("Publicação atualizada."));
        }} />}
      {reporting && <ReportDialog Modal={Modal} post={post} onClose={() => setReporting(false)} onSent={() => {
        setReported(true);
        setReporting(false);
        onFlash(t("Denúncia recebida pela moderação."));
      }} />}
      {removing && <form className="post-removal" onSubmit={moderate}><label>{t("Motivo da remoção")}<input required maxLength={1000} value={removalReason} onChange={(e) => setRemovalReason(e.target.value)} /></label><button className="danger" disabled={deleting || !removalReason.trim()}>{t("Confirmar remoção")}</button><button type="button" className="secondary" onClick={() => setRemoving(false)}>{t("Cancelar")}</button></form>}
      {concealed ? <div className="feed-warning">
        <b>{t("Conteúdo sensível")}</b>
        <button type="button" className="secondary" onClick={() => setRevealed(true)}>{t("Ver conteúdo")}</button>
      </div> : <>
      <Byline post={state} />
      {revision.content && <Caption text={revision.content} onScope={onScope} onOpenProfile={onOpenProfile} />}
      <Poll post={post} onFlash={onFlash} />
      <Gallery post={post} imageAlt={revision.imageAlt} Image={ProtectedImage} />
      {post.fileUnavailable && (
        <p className="privacy-note">
          {t("Você não tem acesso ao anexo desta publicação.")}
        </p>
      )}
      {post.file && (
        <>
          {post.file.type?.startsWith("video/") && post.file.previewUrl && <ProtectedVideo file={post.file} autoPlay={videoMode} />}
          {!videoMode && (
          <button
            className="attachment"
            onClick={() =>
              downloadFile(post.file).catch((e) => onFlash(e.message))
            }
          >
            <span>▣</span>
            <div>
              <b>{post.file.name}</b>
              <small>
                {fmtSize(post.file.size)} · {fileAudience(post.file.visibility, t)}
              </small>
            </div>
            <strong>↓</strong>
          </button>
          )}
        </>
      )}
      </>}
      {!videoMode && <PostTools post={state} viewer={currentUserId} onFlash={onFlash} onHide={onHide} refresh={refreshFeed}
        onUpdate={(data) => { setPatch((current) => ({ ...current, ...data })); onUpdate?.(data); }} />}
      <div className="post-actions">
        <button
          aria-label={t(liked ? "Curtir (curtido)" : "Curtir")}
          aria-pressed={liked}
          aria-describedby={likeDescription}
          disabled={liking}
          className={liked ? "liked" : ""}
          onClick={like}
        >
          <Heart aria-hidden="true" size={16} fill={liked ? "currentColor" : "none"}/> ({likes ?? 0})
          <span id={likeDescription} hidden>{t("Curtidas")}: {likes ?? 0}</span>
        </button>
        <button disabled={concealed} aria-label={`${t("Comentários")} (${count})`} aria-expanded={show && !concealed} onClick={loadComments}>
          <MessageCircle aria-hidden="true" size={16}/> ({count})
        </button>
        <button onClick={share}>↗ {t("Compartilhar")}</button>
        {!videoMode && bookmarkButton}
        {!videoMode && reportButton}
        <button aria-pressed={reposted} disabled={reposting} className={reposted ? "liked" : ""} onClick={repost}>⇄ {reposted ? t("Repostado") : t("Repostar")} {reposts}</button>
      </div>
      {show && !concealed && (
        <div className="comments">
          {targetCommentId && commentsReady && !comments.some((row) => row.id === targetCommentId && !row.deleted) &&
            <p className="comment-target-note" role="status">
              {t(targetCommentLabel ? "O comentário deste link não está mais disponível." : "O comentário desta notificação não está mais disponível.")}
            </p>}
          <CommentThreads canPin={currentUserId === post.author.id} onRefresh={refreshComments} Image={ProtectedImage} comments={comments} busy={sending} currentUserId={currentUserId} postId={post.id}
            Modal={Modal} onFlash={onFlash} targetCommentId={targetCommentId} targetCommentLabel={targetCommentLabel}
            onSaved={(patch) => {
              setComments((rows) => rows.map((row) => row.id === patch.id ? { ...row, ...patch } : row));
              refreshComments().catch(() => { /* The confirmed edit already appears in the thread. */ });
              onFlash(t("Comentário atualizado."));
            }} onRemoved={(id) => {
              setComments((rows) => rows.some((row) => row.parentId === id && !row.deleted)
                ? rows.map((row) => row.id === id ? { id, deleted: true } : row)
                : rows.filter((row) => row.id !== id && (!row.deleted || rows.some((replying) => replying.parentId === row.id && replying.id !== id && !replying.deleted))));
              setCount((value) => Math.max(0, value - 1));
              if (reply?.id === id) setReply(null);
              commentInput.current?.focus();
              refreshComments().catch(() => { /* The confirmed removal already appears in the thread. */ });
              onFlash(t("Comentário apagado."));
            }} onReply={(target) => {
            setReply(target);
            commentInput.current?.focus();
          }} />
          {reply && <div className="comment-reply-target" role="group" aria-label={t("Resposta a comentário")}>
            <span>{t("Respondendo ao comentário de")} <b>{reply.user?.name || t("Conta")}</b></span>
            <button type="button" className="secondary" disabled={sending} onClick={() => {
              setReply(null);
              commentInput.current?.focus();
            }}>{t("Cancelar resposta")}</button>
          </div>}
          <CommentAttachment fileId={commentFile} onChange={setCommentFile} disabled={sending} />
          <div className="comment-compose">
            <input ref={commentInput}
              maxLength={2000}
              disabled={sending}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  sendComment();
              }}
              placeholder={t(reply ? "Escreva sua resposta…" : "Escreva um comentário…")}
            />
            <button disabled={sending || !comment.trim()} onClick={sendComment}>
              {t(sending ? "Enviando…" : "Enviar")}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function SharedPost({ postId, user, onFlash, onOpenProfile, openComments = false, targetCommentId, targetCommentLabel }) {
  const { t } = useLanguage();
  const [deleted, setDeleted] = useState(false);
  const [post, setPost] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setDeleted(false);
    setError("");
    setPost(null);
    api(`/posts/${encodeURIComponent(postId)}`, {
      signal: controller.signal,
    })
      .then(setPost)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [postId]);
  return (
    <>
      <PageTitle kicker="REDE" title="Publicação" />
      {error || deleted ? (
        <div className="empty" role="alert">{deleted ? t("Publicação excluída.") : error}</div>
      ) : post ? (
        <Post
          post={post}
          currentUserId={user.id}
          onFlash={onFlash}
          onOpenProfile={onOpenProfile}
          openComments={openComments}
          targetCommentId={targetCommentId}
          targetCommentLabel={targetCommentLabel}
          onDelete={() => {
            setPost(null);
            setDeleted(true);
          }}
        />
      ) : (
        <div className="empty">{t("Carregando publicação…")}</div>
      )}
    </>
  );
}

export { CommentDraftContext, Feed, Post, SharedPost };
