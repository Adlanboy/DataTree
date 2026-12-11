import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export const feedMutePath = (id) => `/me/feed-mutes/${encodeURIComponent(id)}`;

export default function FeedMutes({ onFlash }) {
  const [profiles, setProfiles] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api("/me/feed-mutes", { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted && Array.isArray(rows)) setProfiles(rows);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [attempt]);

  async function show(profile) {
    if (busy) return;
    setBusy(profile.id);
    setError("");
    try {
      await api(feedMutePath(profile.id), { method: "DELETE" });
      setProfiles((rows) => rows.filter((row) => row.id !== profile.id));
      onFlash("Perfil removido da lista de silenciados no Feed.");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="settings card feed-mutes-settings" aria-labelledby="feed-mutes-title">
      <h2 id="feed-mutes-title">Perfis silenciados no Feed</h2>
      <p>O silêncio é privado e não muda quem você segue, as mensagens nem as notificações.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {profiles ? profiles.length ? <ul>{profiles.map((profile) => (
        <li key={profile.id}>
          <span><b>{profile.name || "Perfil indisponível"}</b>{profile.username && <small>@{profile.username}</small>}</span>
          <button className="secondary" disabled={busy !== null} onClick={() => show(profile)}
            aria-label={`Voltar a mostrar ${profile.username ? "@" + profile.username : "perfil indisponível"} no Feed`}>
            Voltar a mostrar no Feed
          </button>
        </li>
      ))}</ul> : <p>Nenhum perfil silenciado.</p>
        : error ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</button>
          : <p role="status">Carregando perfis silenciados…</p>}
    </section>
  );
}
