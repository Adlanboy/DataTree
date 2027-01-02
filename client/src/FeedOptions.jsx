import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";
import "./feed.css";

const audiences = { profile: "Quem vê meu perfil", friends: "Amigos mútuos", close: "Melhores amigos" };

export function ComposerOptions({ compose, files, hasImage }) {
  const { t } = useLanguage();
  const { options, setOptions, fileId, publishing } = compose;
  const set = (key, value) => setOptions((previous) => ({ ...previous, [key]: value }));
  const images = options.images || [];
  const summary = [options.story ? "Story • 24 h" : "Publicação", audiences[options.audience || "profile"],
    options.schedule && "Agendada", options.sensitive && "Sensível", options.choices && "Enquete", images.length > 0 && "Carrossel"];
  return <details className="feed-extra">
    <summary>{summary.filter(Boolean).map(t).join(" · ")}</summary>
    <fieldset disabled={publishing} className="feed-forms">
      <label>{t("Público")}
        <select value={options.audience || "profile"} onChange={(event) => set("audience", event.target.value)}>
          {Object.entries(audiences).map(([key, name]) => <option key={key} value={key}>{t(name)}</option>)}
        </select>
      </label>
      <label className="feed-choice"><input type="checkbox" checked={!!options.story} onChange={(event) => set("story", event.target.checked)} />
        {t("Story por 24 horas")}</label>
      <label className="feed-choice"><input type="checkbox" checked={!!options.sensitive} onChange={(event) => set("sensitive", event.target.checked)} />
        {t("Avisar sobre conteúdo sensível")}</label>
      <label>{t("Agendar no horário local")}
        <input type="datetime-local" value={options.schedule || ""} onChange={(event) => set("schedule", event.target.value)} />
      </label>
      {compose.restrictPlace ? <small>{t("A proteção de localização está ativa. O lugar do rascunho não será publicado.")}</small> :
        <label>{t("Lugar público ou região")}
          <input maxLength={100} value={options.place || ""} onChange={(event) => set("place", event.target.value)} />
        </label>}
      <label>{t("Enquete · 2 a 6 opções, uma por linha")}
        <textarea rows={3} value={options.choices || ""} maxLength={606} onChange={(event) => set("choices", event.target.value)} />
      </label>
      <small>{t("Use #assunto e @usuario no texto da publicação. Os anexos conservam o acesso definido na biblioteca, mesmo depois que o story expira.")}</small>
      {hasImage && <>
        <label>{t("Adicionar foto ao carrossel")}
          <select value="" disabled={images.length >= 9} onChange={(event) => event.target.value &&
            set("images", [...images, { id: event.target.value, alt: "" }])}>
            <option value="">{t("Escolha até mais nove fotos")}</option>
            {files.filter((file) => file.type?.startsWith("image/") && file.id !== fileId && !images.some((extra) => extra.id === file.id))
              .map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
        </label>
        {images.map((image, i) => <div key={image.id} className="feed-line">
          <label>{files.find((file) => file.id === image.id)?.name || t("Imagem indisponível")} · {t("texto alternativo")}
            <input value={image.alt} maxLength={300} onChange={(event) =>
              set("images", images.map((row, at) => at === i ? { ...row, alt: event.target.value } : row))} />
          </label>
          <button type="button" className="secondary" onClick={() => set("images", images.filter((row) => row.id !== image.id))}>
            {t("Remover foto")} {i + 2}</button>
        </div>)}
      </>}
    </fieldset>
  </details>;
}

const scopes = {
  community: "Comunidade", following: "Seguindo", stories: "Stories", highlights: "Destaques", interests: "Interesses",
  archive: "Meus stories", scheduled: "Agendadas", history: "Histórico", hidden: "Ocultas",
};
export function FeedControls({ scope, onScope, onFlash, bump, online }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const [tags, setTags] = useState("");
  const [friend, setFriend] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    api("/feed/preferences", { signal: controller.signal }).then((row) => {
      if (controller.signal.aborted) return;
      setTags(row.interests.join(" "));
      setPrefs(row);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [open, attempt]);
  async function update(path, body, message) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(path, body ? { method: "PUT", body: JSON.stringify(body) } : { method: "DELETE" });
      if (body?.username) setFriend("");
      setAttempt((i) => i + 1);
      bump();
      onFlash(t(message));
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  return <>
    <nav className="tabs feed-scopes" aria-label={t("Tipo de feed")}>
      {Object.entries(scopes).map(([key, label]) => <button key={key} aria-pressed={scope === key}
        className={scope === key ? "active" : ""} onClick={() => onScope(key)}>{t(label)}</button>)}
    </nav>
    {scope.startsWith("#") && <p role="status">{t("Publicações sobre")} <b>{scope}</b></p>}
    {scope === "history" && <div className="feed-line">
      <small>{t("As leituras ficam na sua conta e entram no alcance agregado dos autores.")}</small>
      <button type="button" className="secondary" disabled={busy || !online}
        onClick={() => confirm(t("Limpar o seu histórico de leituras?")) && update("/me/post-history", null, "Histórico apagado.")}>{t("Limpar histórico")}</button>
    </div>}
    {scope === "interests" && <p>{t("Defina os assuntos de interesse abaixo para filtrar por hashtags.")}</p>}
    <button className="feed-link" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {t("Em alta, interesses e melhores amigos")}
    </button>
    {error && <div role="alert" className="error">{error}
      {open && <button type="button" className="secondary" onClick={() => setAttempt((i) => i + 1)}>{t("Tentar de novo")}</button>}</div>}
    {open && !prefs && !error && <p role="status">{t("Carregando…")}</p>}
    {open && prefs && <fieldset disabled={busy || !online} className="feed-forms card">
      <strong>{t("Em alta nos últimos sete dias")}</strong>
      <div className="feed-line">
        {prefs.trending.map(({ topic, count }) => <button key={topic} className="secondary" type="button"
          onClick={() => onScope("#" + topic)}>#{topic} · {count}</button>)}
        {!prefs.trending.length && <small>{t("Ainda não há assuntos em alta.")}</small>}
      </div>
      <label>{t("Meus interesses · separe com espaços")}
        <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder={t("#arquitetura #fotografia")} />
      </label>
      <button className="secondary" type="button" onClick={() => update("/feed/interests",
        { topics: tags.split(/[\s,]+/).filter(Boolean) }, "Interesses atualizados.")}>{t("Guardar interesses")}</button>
      <label>{t("Melhores amigos · somente amizades mútuas")}
        <input value={friend} onChange={(event) => setFriend(event.target.value)} placeholder={t("@usuario")} />
      </label>
      <button className="secondary" type="button" disabled={!friend.trim()} onClick={() =>
        update("/feed/friends", { username: friend }, "Adicionado aos melhores amigos.")}>{t("Adicionar à lista")}</button>
      <div className="feed-line">
        {prefs.friends.map((person) => <button key={person.id} type="button" className="secondary"
          onClick={() => update("/feed/friends/" + person.id, null, "Removido da lista.")}>{t("Remover @")}{person.username}</button>)}
      </div>
    </fieldset>}
  </>;
}

export function Caption({ text, onScope, onOpenProfile }) {
  const parts = text.split(/((?<![\p{L}\p{N}_])(?:#[\p{L}\p{N}_]{1,40}(?![\p{L}\p{N}_])|@[\w-]{2,31}(?:\.[\w-]+)*))/gu);
  return <p className="post-text">{parts.map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("#") && onScope)
      return <button key={i} type="button" className="feed-link" onClick={() => onScope(part)}>{part}</button>;
    if (part.startsWith("@") && onOpenProfile)
      return <button key={i} type="button" className="feed-link" onClick={() => onOpenProfile({ username: part.slice(1), name: part })}>{part}</button>;
    return <b key={i}>{part}</b>;
  })}</p>;
}

export function useVisit(id, target, count) {
  useEffect(() => {
    if (!count || !target.current || !window.IntersectionObserver) return;
    let delay;
    let visible = false;
    let stopped = false;
    function schedule() {
      clearTimeout(delay);
      if (!visible || document.hidden || stopped || navigator.onLine === false) return;
      delay = setTimeout(() => {
        observer.disconnect();
        stopped = true;
        api(`/posts/${id}/view`, { method: "PUT" }).catch(() => {});
      }, 1200);
    }
    const observer = new window.IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.25;
      schedule();
    }, { threshold: [0.25] });
    observer.observe(target.current);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      clearTimeout(delay);
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    };
  }, [id, target, count]);
}
