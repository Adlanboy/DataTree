import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export default function ChatSettings({ onFlash }) {
  const { t } = useLanguage();
  const [state, setState] = useState(null);
  const [privacy,setPrivacy] = useState({});
  const [policy, setPolicy] = useState("everyone");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    api("/me/message-privacy", { signal }).then((data) => {
      if (signal.aborted) return;
      if (!data?.policy || !Array.isArray(data.blocked)) throw new Error(t("Não deu pra carregar as opções de mensagens."));
      setState(data);
      setPolicy(data.policy);
      setPrivacy({receipts: data.receipts,activity: data.activity});
    }).catch((e) => { if (!signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [attempt]);

  async function save(event) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    setError("");
    try {
      const data = await api("/me/message-privacy", { method: "PATCH", body: JSON.stringify({ policy, ...privacy }) });
      setState(data);
      setPolicy(data.policy);
      setPrivacy({receipts: data.receipts,activity: data.activity});
      onFlash(t("Privacidade das mensagens salva."));
    } catch (e) { setError(e.message); }
    finally { setWorking(false); }
  }

  async function unblock(person) {
    if (working) return;
    setWorking(true);
    setError("");
    try {
      await api(`/messages/blocks/${encodeURIComponent(person.id)}`, { method: "DELETE" });
      setState((current) => ({ ...current, blocked: current.blocked.filter((blocked) => blocked.id !== person.id) }));
      onFlash(t("Conta desbloqueada no chat."));
    } catch (e) { setError(e.message); }
    finally { setWorking(false); }
  }

  return (
    <section className="settings card chat-privacy" aria-labelledby="chat-privacy-title">
      <h2 id="chat-privacy-title">{t("Privacidade das mensagens")}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!state ? (error ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar novamente")}</button>
        : <p role="status">{t("Carregando opções de mensagens…")}</p>) : (
        <>
          {state.restrictedContacts && <p>{t("Proteção para menores ativa. Novas mensagens diretas exigem amizade mútua. Presença e confirmações de leitura estão desativadas.")}</p>}
          <form onSubmit={save}>
            <label>{t("Quem pode te mandar mensagens")}
              <select aria-label={t("Quem pode te mandar mensagens")} value={policy} onChange={(e) => setPolicy(e.target.value)} disabled={working}>
                {!state.restrictedContacts && <><option value="everyone">{t("Qualquer conta")}</option>
                <option value="requests">{t("Aprovar solicitações de quem eu não sigo")}</option></>}
                <option value="following">{state.restrictedContacts ? t("Somente amigos mútuos") : t("Só quem eu sigo")}</option>
                <option value="none">{t("Ninguém")}</option>
              </select>
            </label>
            <label className="chat-option-check"><input type="checkbox" disabled={working || state.restrictedContacts} checked={!!privacy.receipts}
              onChange={(e) => setPrivacy({...privacy, receipts:e.target.checked})}/>{t("Compartilhar confirmações de leitura")}</label>
            <label className="chat-option-check"><input type="checkbox" disabled={working || state.restrictedContacts} checked={!!privacy.activity}
              onChange={(e) => setPrivacy({...privacy, activity:e.target.checked})}/>
              {t("Mostrar presença, digitação e gravação nesta conversa enquanto estiver aberta e último acesso por 24 h")}</label>
            <button className="secondary" disabled={working || (policy === state.policy && privacy.receipts === state.receipts && privacy.activity === state.activity)}>{t("Salvar privacidade")}</button>
          </form>
          <h3>{t("Bloqueios no chat")}</h3>
          <p>{t("Bloquear impede novos envios nos dois sentidos, mas mantém o histórico e não avisa a pessoa.")}</p>
          {state.blocked.length ? <ul>{state.blocked.map((person) => (
            <li key={person.id}><span>@{person.username}</span>
              <button className="secondary" disabled={working} onClick={() => unblock(person)}>{t("Desbloquear")} @{person.username}</button>
            </li>
          ))}</ul> : <p>{t("Nenhuma conta bloqueada no chat.")}</p>}
        </>
      )}
    </section>
  );
}
