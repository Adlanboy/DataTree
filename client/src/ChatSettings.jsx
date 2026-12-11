import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export default function ChatSettings({ onFlash }) {
  const [state, setState] = useState(null);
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
      if (!data?.policy || !Array.isArray(data.blocked)) throw new Error("Não deu pra carregar as opções de mensagens.");
      setState(data);
      setPolicy(data.policy);
    }).catch((e) => { if (!signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [attempt]);

  async function save(event) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    setError("");
    try {
      const data = await api("/me/message-privacy", { method: "PATCH", body: JSON.stringify({ policy }) });
      setState(data);
      setPolicy(data.policy);
      onFlash("Privacidade das mensagens salva.");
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
      onFlash("Conta desbloqueada no chat.");
    } catch (e) { setError(e.message); }
    finally { setWorking(false); }
  }

  return (
    <section className="settings card chat-privacy" aria-labelledby="chat-privacy-title">
      <h2 id="chat-privacy-title">Privacidade das mensagens</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!state ? (error ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button>
        : <p role="status">Carregando opções de mensagens…</p>) : (
        <>
          <form onSubmit={save}>
            <label>Quem pode te mandar mensagens
              <select aria-label="Quem pode te mandar mensagens" value={policy} onChange={(e) => setPolicy(e.target.value)} disabled={working}>
                <option value="everyone">Qualquer conta</option>
                <option value="following">Só quem eu sigo</option>
                <option value="none">Ninguém</option>
              </select>
            </label>
            <button className="secondary" disabled={working || policy === state.policy}>Salvar privacidade</button>
          </form>
          <h3>Bloqueios no chat</h3>
          <p>Bloquear impede novos envios nos dois sentidos, mas mantém o histórico e não avisa a pessoa.</p>
          {state.blocked.length ? <ul>{state.blocked.map((person) => (
            <li key={person.id}><span>@{person.username}</span>
              <button className="secondary" disabled={working} onClick={() => unblock(person)}>Desbloquear @{person.username}</button>
            </li>
          ))}</ul> : <p>Nenhuma conta bloqueada no chat.</p>}
        </>
      )}
    </section>
  );
}
