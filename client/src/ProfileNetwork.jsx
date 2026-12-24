import { requestNotice, useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

const labels = { followers: "Seguidores", following: "Seguindo" };
const listUrl = (username, direction, before) => {
  const query = new URLSearchParams({ direction });
  if (before) query.set("before", before);
  return `/users/${encodeURIComponent(username)}/network?${query}`;
};

function NetworkPanel({ Modal, Avatar, profile, initial, onClose, onOpenProfile }) {
  const { t } = useLanguage();
  const [direction, setDirection] = useState(initial);
  const [people, setPeople] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const request = useRef(null);
  const pending = useRef(null);

  async function load(type, before, signal) {
    setBusy(true);
    setError("");
    try {
      const result = await api(listUrl(profile.username, type, before), { signal });
      if (signal.aborted) return;
      setPeople((existing) => before
        ? [...existing, ...result.people.filter((person) => !existing.some((row) => row.id === person.id))]
        : result.people);
      setCursor(result.nextCursor);
    } catch (reason) {
      if (!signal.aborted) setError(requestNotice(reason));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const current = new AbortController();
    request.current = current;
    pending.current = null;
    setPeople([]);
    setCursor(null);
    load(direction, null, current.signal);
    return () => current.abort();
  }, [profile.username, direction, retry]);

  async function more() {
    const signal = request.current?.signal;
    if (!signal || signal.aborted || busy || pending.current || !cursor) return;
    pending.current = signal;
    try {
      await load(direction, cursor, signal);
    } finally {
      if (pending.current === signal) pending.current = null;
    }
  }

  return (
    <Modal title={t("Rede do perfil")} onClose={onClose} className="profile-network">
      <p><b>@{profile.username}</b> {t("· A lista mostra só perfis visíveis para você.")}</p>
      <div className="tabs" role="group" aria-label={t("Tipo de lista")}>
        {Object.entries(labels).map(([kind, label]) => (
          <button key={kind} type="button" aria-pressed={direction === kind}
            className={direction === kind ? "active" : ""} onClick={() => setDirection(kind)}>{t(label)}</button>
        ))}
      </div>
      {busy && <p role="status">{t("Carregando pessoas…")}</p>}
      {error && <div className="error" role="alert">
        {error} {!cursor && <button className="secondary" onClick={() => setRetry((value) => value + 1)}>{t("Tentar novamente")}</button>}
      </div>}
      {!busy && !error && !people.length && <p role="status">{t("Nenhum perfil visível nesta lista.")}</p>}
      {!!people.length && <ul className="network-people" aria-label={t(labels[direction])}>
        {people.map((person) => <li key={person.id}>
          <button className="secondary network-person" onClick={() => { onClose(); onOpenProfile(person); }}>
            <span aria-hidden="true"><Avatar user={person} /></span>
            <span><b>{person.name}</b><small>@{person.username}</small></span>
          </button>
        </li>)}
      </ul>}
      {cursor && <button className="secondary" disabled={busy} onClick={more}>{error ? t("Tentar carregar mais") : t("Carregar mais pessoas")}</button>}
    </Modal>
  );
}

export default function NetworkStats({ Modal, Avatar, profile, postCount, enabled = true, onOpenProfile }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(null);
  const statLabel = (kind) => kind === "followers" && profile.followers === 1
    ? t("seguidor") : t(labels[kind]).toLowerCase();
  return (
    <>
      <div className="profile-stats">
        {Object.keys(labels).map((kind) => (
          <button key={kind} type="button" className="profile-network-count" disabled={!enabled}
            aria-label={`${t("Ver")} ${profile[kind] || 0} ${statLabel(kind)}`} onClick={() => setOpen(kind)}>
            <b>{profile[kind] || 0} <span>{statLabel(kind)}</span></b>
          </button>
        ))}
        <b>{postCount}<span>{t("publicações")}</span></b>
      </div>
      {open && <NetworkPanel Modal={Modal} Avatar={Avatar} profile={profile} initial={open}
        onClose={() => setOpen(null)} onOpenProfile={onOpenProfile} />}
    </>
  );
}
