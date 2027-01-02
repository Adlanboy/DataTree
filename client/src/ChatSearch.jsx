import {useLanguage} from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

export default function ChatSearch({ Modal, contact, user, onClose, onReply, formatDate }) {
  const { t } = useLanguage();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);

  async function search(value, before) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setBusy(true);
    if (!before) {
      setQuery(value);
      setMatches([]);
      setCursor(null);
      setExpanded(null);
    }
    try {
      const result = await api(`/messages/${encodeURIComponent(contact.id)}/search`, {
        method: "POST", signal: controller.signal,
        body: JSON.stringify({ query: value, ...(before ? { before } : {}) }),
      });
      if (controller.signal.aborted) return;
      setMatches((existing) => before ? [...existing, ...result.matches] : result.matches);
      setCursor(result.nextCursor);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Modal title={t("Buscar na conversa")} onClose={onClose} className="chat-search">
      <form className="chat-search-form" role="search" onSubmit={(event) => {
        event.preventDefault();
        if (Array.from(input.trim()).length >= 2) search(input.trim());
      }}>
        <label>{t("Palavra ou trecho")}
          <input type="search" value={input} maxLength={96} onChange={(event) => setInput(event.target.value)} />
        </label>
        <button className="primary" disabled={Array.from(input.trim()).length < 2 || (busy && input.trim() === query)}>{t("Buscar")}</button>
      </form>
      {busy && <p role="status">{t("Buscando na conversa…")}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!!query && !busy && !error && !matches.length && <p role="status">{t("Nenhuma mensagem encontrada para")} “{query}”.</p>}
      {!!matches.length && <ul className="chat-search-results" aria-label={`${t("Resultados para")} ${query}`}>
        {matches.map((row) => (
          <li key={row.id} className="card">
            <small><b>{row.sender_id === user.id ? t("Você") : contact.name}</b> · {formatDate(row.created_at)}</small>
            {expanded === row.id ? <p>{row.text}</p> : <p>{row.snippet.before}<mark>{row.snippet.match}</mark>{row.snippet.after}</p>}
            <div className="chat-search-result-actions">
              {row.snippet.clipped && <button type="button" className="secondary" aria-expanded={expanded === row.id}
                onClick={() => setExpanded((current) => current === row.id ? null : row.id)}>
                {expanded === row.id ? t("Mostrar trecho") : t("Ler mensagem inteira")}
              </button>}
              {onReply && <button type="button" className="secondary" onClick={() => onReply(row)}>{t("Responder a esta mensagem")}</button>}
            </div>
          </li>
        ))}
      </ul>}
      {cursor && <button type="button" className="secondary" disabled={busy} onClick={() => search(query, cursor)}>{t("Mais resultados")}</button>}
    </Modal>
  );
}
