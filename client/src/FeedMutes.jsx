import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export const feedMutePath = (id) => `/me/feed-mutes/${encodeURIComponent(id)}`;

export default function FeedMutes({ onFlash }) {
  const { t } = useLanguage();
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
      onFlash(t("Perfil removido da lista de silenciados no Feed."));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="settings card feed-mutes-settings" aria-labelledby="feed-mutes-title">
      <h2 id="feed-mutes-title">{t("Perfis silenciados no Feed")}</h2>
      <p>{t("O silêncio é privado e não muda quem você segue, as mensagens nem as notificações.")}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {profiles ? profiles.length ? <ul>{profiles.map((profile) => (
        <li key={profile.id}>
          <span><b>{profile.name || t("Perfil indisponível")}</b>{profile.username && <small>@{profile.username}</small>}</span>
          <button className="secondary" disabled={busy !== null} onClick={() => show(profile)}
            aria-label={`${t("Voltar a mostrar")} ${profile.username ? "@" + profile.username : t("perfil indisponível")} ${t("no Feed")}`}>
            {t("Voltar a mostrar no Feed")}
          </button>
        </li>
      ))}</ul> : <p>{t("Nenhum perfil silenciado.")}</p>
        : error ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar de novo")}</button>
          : <p role="status">{t("Carregando perfis silenciados…")}</p>}
      <FeedFilters onFlash={onFlash} />
    </section>
  );
}

export function FeedFilters({ onFlash }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [terms, setTerms] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || data) return;
    const controller = new AbortController();
    setError("");
    api("/me/feed-filters", { signal: controller.signal }).then((value) => {
      if (controller.signal.aborted) return;
      setTerms(value.terms.join("\n"));
      setData(value);
    }).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [open, data]);
  async function save(path, body) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("/me/feed-" + path, body ? { method: "PUT", body: JSON.stringify(body) } : { method: "DELETE" });
      if (path === "filters") setTerms(result.terms.join("\n"));
      else {
        setData((current) => ({ ...current, restricted: result }));
        setUsername("");
      }
      onFlash(t("Preferências do feed atualizadas."));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
      {t("Palavras ocultas e contas restritas")}
    </button>
    {open && <>
      {error && <p role="alert" className="error">{error}</p>}
      {!data && !error && <p role="status">{t("Lendo preferências…")}</p>}
      {data && <fieldset disabled={busy} className="feed-forms">
        <label>{t("Ocultar textos e comentários de outras contas com estes termos")}
          <textarea rows={4} value={terms} onChange={(e) => setTerms(e.target.value)} />
        </label>
        <small>{t("Até 30 termos, um por linha. O filtro ignora maiúsculas e acentos, e encontra trechos de palavras.")}</small>
        <button className="secondary" type="button" onClick={() => save("filters", { terms: terms.split("\n").filter((term) => term.trim()) })}>
          {t("Salvar palavras ocultas")}
        </button>
        <label>{t("Restringir participação nas minhas publicações")}
          <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder={t("@usuario")} />
        </label>
        <small>{t("Só a conta restrita verá os comentários dela nas suas publicações. Você deixará de receber novos avisos de interações dela no feed. Remover a restrição volta a exibir esses comentários.")}</small>
        <button type="button" className="secondary" disabled={!username.trim()} onClick={() => save("restrictions", { username })}>{t("Restringir conta")}</button>
        {data.restricted.map((item) => <button key={item.id} className="secondary" type="button"
          onClick={() => save("restrictions/" + encodeURIComponent(item.id))}>
          {t("Remover restrição de")} {item.username ? "@" + item.username : t("perfil indisponível")}
        </button>)}
      </fieldset>}
    </>}
  </>;
}
