import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import logo from "./logo.jpeg";
import { QRCodeSVG } from "qrcode.react";
import { Link, Briefcase, Code, Video, Music, ShoppingBag, BookOpen, Globe } from "lucide-react";

const icons = { link: ["Link",Link], briefcase: ["Trabalho",Briefcase], code: ["Código",Code], video: ["Vídeo",Video],
  music: ["Música",Music], shop: ["Loja",ShoppingBag], book: ["Livro",BookOpen], globe: ["Site",Globe] };

function recordClick(username,index,url) {
  // Leave navigation independent of the availability of analytics.
  fetch(`/api/public/cards/${encodeURIComponent(username)}/click`, {
    method: "POST", credentials: "omit", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index, url }),
  }).catch(() => {});
}

const cardUrl = (username) => {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("card", username);
  return url.href;
};
const themes = { grafite: "Grafite", claro: "Claro", floresta: "Floresta" };

function Card({ data, preview = false }) {
  return (
    <article className="tree-card" data-card-theme={data.theme}>
      <span className="tree-card-badge">@{data.username}</span>
      {preview ? <h2>{data.title || "Seu título aqui"}</h2> : <h1>{data.title}</h1>}
      {data.description && <p>{data.description}</p>}
      <ul className="tree-card-links">
        {data.links.map((link, index) => {
          const Icon = icons[link.icon]?.[1] || Link;
          let domain = "";
          try { domain = new URL(link.url).hostname; } catch { /* Incomplete preview. */ }
          return (
            <li key={index}>
              {preview ? (
                <span className="tree-card-link">
                  <Icon size={20} aria-hidden="true" />
                  <span>{link.label || "Seu link"}{domain && <small>{domain}</small>}</span>
                  <span aria-hidden="true">↗</span>
                </span>
              ) : (
                <a className="tree-card-link" href={link.url} onClick={() => recordClick(data.username,index,link.url)} target="_blank" rel="noopener noreferrer nofollow ugc">
                  <Icon size={20} aria-hidden="true" />
                  <span>{link.label}<small>{domain}</small></span>
                  <span aria-hidden="true">↗</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {!data.links.length && preview && <p>Os links que você adicionar aparecem aqui.</p>}
      <div className="tree-card-signature"><img src={logo} alt="" /> DataTree</div>
    </article>
  );
}

export function PublicCard({ username }) {
  const [state, setState] = useState({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true });
    fetch(`/api/public/cards/${encodeURIComponent(username)}`, {
      signal: controller.signal, credentials: "omit",
    }).then(async (response) => {
      if (response.status === 404) return { unavailable: true };
      if (!response.ok) throw new Error("Falha ao carregar");
      return { data: await response.json() };
    }).then((result) => {
      if (!controller.signal.aborted) setState(result);
    }).catch(() => {
      if (!controller.signal.aborted) setState({ error: true });
    });
    return () => controller.abort();
  }, [username, attempt]);

  return (
    <main className="tree-card-public">
      {state.data ? <Card data={state.data} /> : (
        <section className="tree-card-message">
          {state.loading ? <p role="status">Carregando cartão…</p> : state.unavailable
            ? <h1>Cartão indisponível</h1>
            : <><h1>Não deu pra carregar</h1><button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button></>}
        </section>
      )}
      <a className="tree-card-home" href="/">Abrir DataTree</a>
    </main>
  );
}

export function CardEditor({ user, onBack }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const clickLabel = url => {
    const n = saved.clicks?.[saved.links.findIndex(link => link.url === url)] ?? 0;
    return n === 1 ? "1 clique" : `${n} cliques`;
  };
  const nextKey = useRef(0);
  const dragging = useRef(null);
  const hydrate = (card) => ({ ...card, links: card.links.map((link) => ({ ...link, key: ++nextKey.current })) });

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api("/me/card", { signal: controller.signal }).then((card) => {
      if (!controller.signal.aborted) {
        setSaved(card);
        setDraft(hydrate(card));
      }
    }).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [attempt]);

  const edit = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const updateLink = (key, patch) => setDraft((current) => ({
    ...current, links: current.links.map((item) => item.key === key ? { ...item, ...patch } : item),
  }));
  const move = (index, by) => setDraft((current) => {
    const links = [...current.links];
    const destination = index + by;
    if (destination < 0 || destination >= links.length) return current;
    links.splice(destination,0,...links.splice(index,1));
    return { ...current, links };
  });

  async function persist(unpublish = false) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const card = await api(unpublish ? "/me/card/unpublish" : "/me/card", unpublish
        ? { method: "POST" }
        : { method: "PUT", body: JSON.stringify({ ...draft, links: draft.links.map(({ label, url, icon }) => ({ label, url, icon })) }) });
      setSaved(card);
      if (unpublish) edit({ published: false });
      else setDraft(hydrate(card));
      setMessage(card.published ? "Cartão publicado. Já pode compartilhar o link."
        : unpublish ? "Cartão retirado do ar." : "Rascunho salvo.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    setError("");
    setMessage("");
    try {
      await navigator.clipboard.writeText(cardUrl(user.username));
      setMessage("Link copiado.");
    } catch {
      setMessage("Selecione e copie o endereço que aparece acima.");
    }
  }

  return (
    <section className="tree-editor">
      <button className="secondary" onClick={onBack}>Voltar ao perfil</button>
      <h1>Meu cartão de links</h1>
      <p>Junte seus links numa página que qualquer pessoa consegue abrir sem conta.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!draft ? error
        ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button>
        : <p role="status">Carregando seu cartão…</p>
        : (
          <div className="tree-editor-grid">
            <div>
              <form className="card tree-editor-form" onSubmit={(event) => { event.preventDefault(); persist(); }}>
                <fieldset disabled={busy}>
                  <label>Título <input required maxLength={80} value={draft.title} onChange={(e) => edit({ title: e.target.value })} /></label>
                  <label>Descrição <textarea maxLength={240} value={draft.description} onChange={(e) => edit({ description: e.target.value })} /></label>
                  <label>Tema
                    <select aria-label="Tema" value={draft.theme} onChange={(e) => edit({ theme: e.target.value })}>
                      {Object.entries(themes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                    </select>
                  </label>
                </fieldset>
                <fieldset disabled={busy}>
                  <legend>Links (até 8)</legend>
                  {draft.links.map((item, index) => (
                    <div key={item.key} className="tree-editor-link" draggable={!busy}
                      onDragStart={event => { dragging.current = index; event.dataTransfer.setData("text/plain",String(index)); }}
                      onDragEnd={() => { dragging.current = null; }}
                      onDragOver={event => { if (dragging.current !== null) event.preventDefault(); }}
                      onDrop={event => {
                        event.preventDefault();
                        if (!busy && dragging.current !== null) move(dragging.current,index-dragging.current);
                        dragging.current = null;
                      }}>
                      <small>⠿ Arraste para mover · {clickLabel(item.url)}</small>
                      <label>Ícone do link {index + 1}
                        <select value={item.icon || "link"} onChange={event => updateLink(item.key,{ icon: event.target.value })}>
                          {Object.entries(icons).map(([name,[label]]) => <option key={name} value={name}>{label}</option>)}
                        </select>
                      </label>
                      <label>Nome do link {index + 1}
                        <input required maxLength={48} value={item.label} onChange={(e) => updateLink(item.key, { label: e.target.value })} />
                      </label>
                      <label>Endereço do link {index + 1}
                        <input required type="url" maxLength={1024} placeholder="https://" value={item.url} onChange={(e) => updateLink(item.key, { url: e.target.value })} />
                      </label>
                      <div className="tree-editor-actions">
                        <button className="secondary" type="button" disabled={index === 0} aria-label={`Subir link ${index + 1}`} onClick={() => move(index, -1)}>↑</button>
                        <button className="secondary" type="button" disabled={index === draft.links.length - 1} aria-label={`Descer link ${index + 1}`} onClick={() => move(index, 1)}>↓</button>
                        <button className="secondary" type="button" aria-label={`Remover link ${index + 1}`}
                          onClick={() => edit({ links: draft.links.filter((link) => link.key !== item.key) })}>Remover</button>
                      </div>
                    </div>
                  ))}
                  <button className="secondary" type="button" disabled={draft.links.length >= 8}
                    onClick={() => edit({ links: [...draft.links, { key: ++nextKey.current, label: "", url: "" }] })}>
                    Adicionar link
                  </button>
                </fieldset>
                <fieldset disabled={busy}>
                  <label className="tree-editor-switch">
                    <input type="checkbox" checked={draft.published} disabled={!user.publicProfile}
                      onChange={(e) => edit({ published: e.target.checked })} />
                    Publicar cartão ao salvar
                  </label>
                  <p>{user.publicProfile
                    ? "Só título, descrição e links ficam públicos. O cartão sai do ar se o perfil virar privado."
                    : "Seu perfil está privado. Você pode salvar o rascunho, mas não publicar."}</p>
                  <button type="submit" className="primary">{busy ? "Salvando…" : "Salvar cartão"}</button>
                </fieldset>
              </form>
              {saved.published && (
                <div className="card tree-editor-share">
                  <QRCodeSVG className="profile-qr" value={cardUrl(user.username)} size={168} marginSize={4} title="QR Code do cartão" />
                  <p>Cliques são aproximados e somados por URL. Remover a URL do cartão apaga a contagem.</p>
                  <label>Link compartilhável
                    <input value={cardUrl(user.username)} readOnly onFocus={(event) => event.target.select()} />
                  </label>
                  <div className="tree-editor-actions">
                    <button className="secondary" onClick={copy}>Copiar link</button>
                    <a className="secondary" href={cardUrl(user.username)} target="_blank" rel="noreferrer">Ver cartão</a>
                    <button className="secondary" disabled={busy} onClick={() => persist(true)}>Tirar do ar</button>
                  </div>
                </div>
              )}
              {message && <p className="tree-editor-feedback" role="status">{message}</p>}
            </div>
            <aside className="tree-editor-preview" aria-label="Prévia privada">
              <p className="eyebrow">PRÉVIA PRIVADA</p>
              <Card data={draft} preview />
            </aside>
          </div>
        )}
    </section>
  );
}
