import { useLanguage } from "./Locale.jsx";
import React, { useState } from "react";
import { api } from "./api.js";

export function Poll({ post, onFlash }) {
  const { t } = useLanguage();
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const options = result ?? post.poll;
  if (!options?.length) return null;
  const total = options.reduce((sum, row) => sum + row.votes, 0);
  async function vote(position) {
    setBusy(true);
    try {
      setResult(await api(`/posts/${post.id}/vote`, { method: "PUT", body: JSON.stringify({ position }) }));
    } catch (reason) { onFlash(reason.message); }
    finally { setBusy(false); }
  }
  return <fieldset className="feed-forms feed-poll" disabled={busy}>
    <legend>{t("Enquete")} · {total} {t(total === 1 ? "voto" : "votos")}</legend>
    {options.map(({ position, votes, selected, label }) => <button type="button" className="secondary"
      key={position} aria-label={`${label} ${votes}`} aria-pressed={!!selected} onClick={() => vote(position)}>
      <span>{selected ? "✓ " : ""}{label}</span><b>{votes}</b>
    </button>)}
  </fieldset>;
}

export function Gallery({ post, imageAlt, Image }) {
  const [current, setCurrent] = useState(0);
  const images = [...(post.file?.type?.startsWith("image/") && post.file.previewUrl ? [{ file: post.file, alt: imageAlt }] : []),
    ...(post.images || [])];
  if (!images.length) return null;
  const index = Math.min(current, images.length - 1);
  const item = images[index];
  return <>
    <Image key={item.file.id} file={item.file} imageAlt={item.alt} />
    {images.length > 1 && <div className="feed-line feed-gallery" role="group" aria-label="Carrossel de imagens">
      <button type="button" className="secondary" disabled={!index} onClick={() => setCurrent(index - 1)}>Anterior</button>
      <span aria-live="polite">Foto {index + 1} de {images.length}</span>
      <button type="button" className="secondary" disabled={index === images.length - 1} onClick={() => setCurrent(index + 1)}>Próxima</button>
    </div>}
  </>;
}

export function Byline({ post }) {
  const labels = [
    post.publishAt && Date.parse(post.publishAt) > Date.now() && "Agendada",
    post.storyUntil && (post.highlight ? "Story em destaque" : Date.parse(post.storyUntil) > Date.now()
      ? "Story até " + new Date(post.storyUntil).toLocaleString("pt-BR") : "Story arquivado"),
    post.place,
    post.audience === "friends" && "Amigos mútuos",
    post.audience === "close" && "Melhores amigos",
    !!post.collaborator?.accepted && "Com @" + post.collaborator.username,
  ].filter(Boolean);
  return <>
    {labels.length > 0 && <p className="feed-byline">{labels.join(" · ")}</p>}
    {post.quote && <a className="feed-quote" href={"?post=" + encodeURIComponent(post.quote.id)}>
      <b>Publicação original ↗</b> {post.quote.excerpt}
    </a>}
  </>;
}

export function PostTools({ post, viewer, onUpdate, onFlash, onHide, refresh }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const actor = post.collaborator;
  const owner = post.author.id === viewer;
  const invited = actor?.id === viewer && !actor?.accepted;
  async function act(path, body, message, callback, method = "PUT") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(path, { method, ...(body && { body: JSON.stringify(body) }) });
      callback(result);
      onFlash(message);
      setOpen(false);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  const route = `/posts/${post.id}`;
  return <>
    <button className="feed-link" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {invited ? "Convite para colaborar" : t("Mais opções")}
    </button>
    {open && <fieldset disabled={busy} className="feed-forms">
      {owner && <small>Alcance · {post.reach} contas além da sua que leram esta publicação</small>}
      {owner && post.storyUntil && <button type="button" className="secondary"
        onClick={() => act(route + "/highlight", { enabled: !post.highlight }, "Destaque atualizado.", onUpdate)}>
        {post.highlight ? "Tirar dos destaques" : "Destacar permanentemente no perfil"}
      </button>}
      {owner && !actor && <>
        <label>Coautor · pode editar o texto e a descrição da imagem após aceitar
          <input value={username} placeholder="@amigo" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <button type="button" className="secondary" disabled={!username.trim()} onClick={() =>
          act(route + "/collaboration", { username }, "Convite enviado.", (collaborator) => onUpdate({ collaborator }))}>
          Convidar para colaborar
        </button>
      </>}
      {invited && <button type="button" className="secondary" onClick={() =>
        act(route + "/collaboration", { accept: true }, "Convite aceito.", (collaborator) => onUpdate({ collaborator }))}>
        Aceitar coautoria
      </button>}
      {actor && (owner || actor.id === viewer) && <button type="button" className="secondary" onClick={() =>
        act(route + "/collaboration", null, "Colaboração removida.", () => onUpdate({ collaborator: null }), "DELETE")}>
        {actor.unavailable ? "Remover colaborador indisponível" : owner ? "Remover @" + actor.username : invited ? "Recusar convite" : "Sair da colaboração"}
      </button>}
      <label>Repostar com comentário
        <textarea maxLength={5000} value={quote} onChange={(e) => setQuote(e.target.value)} />
      </label>
      <button type="button" className="secondary" disabled={!quote.trim()} onClick={() =>
        act("/posts", { content: quote, quoteId: post.id, sensitive: post.sensitive }, "Publicado com seu comentário.",
          () => { setQuote(""); refresh?.(); }, "POST")}>Publicar no meu perfil</button>
      <button type="button" className="secondary" onClick={() =>
        act(route + "/hidden", null, post.hidden ? "De volta ao feed." : "Publicação oculta.",
          () => { onUpdate({ hidden: !post.hidden }); onHide?.(); }, post.hidden ? "DELETE" : "PUT")}>
        {post.hidden ? "Mostrar no feed" : "Ocultar do feed"}
      </button>
      {error && <p role="alert" className="error">{error}</p>}
    </fieldset>}
  </>;
}

export function CommentAttachment({ fileId, onChange, disabled }) {
  const [images, setImages] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setError("");
    try { setImages((await api("/files")).filter((file) => file.type?.startsWith("image/"))); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }
  return <div className="feed-line">
    {!images ? <button className="feed-link" type="button" disabled={loading || disabled} onClick={load}>Imagem ou GIF da biblioteca</button>
      : images.length ? <label className="feed-select">Imagem ou GIF
        <select disabled={disabled} value={fileId || ""} onChange={(event) => onChange(event.target.value)}>
          <option value="">Sem anexo</option>
          {images.map((file) => <option value={file.id} key={file.id}>{file.name} · {file.visibility}</option>)}
        </select>
      </label> : <small>Sem imagens na biblioteca.</small>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
