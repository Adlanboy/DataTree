import {useLanguage} from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export default function ChatOriginal({ Modal, contact, messageId, authorName, formatDate, onClose }) {
  const { t } = useLanguage();
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api(`/messages/${encodeURIComponent(contact)}/original/${encodeURIComponent(messageId)}`, { signal, cache: "no-store" })
      .then((row) => { if (!signal.aborted) setMessage(row); })
      .catch((reason) => { if (!signal.aborted) setError(reason); });
    return () => controller.abort();
  }, [contact, messageId, attempt]);
  return (
    <Modal title={t("Mensagem original")} className="chat-original" onClose={onClose}>
      {message ? <>
        <p><b>{authorName(message.sender_id)}</b> · <time dateTime={message.created_at}>{formatDate(message.created_at)}</time></p>
        {message.text && <p className="chat-message-text">{message.text}</p>}
        {message.attachment && <p>{message.attachment.unavailable ? t("Anexo indisponível") : `${t("Anexo")}: ${message.attachment.name}`}</p>}
      </> : error ? <>
        <p className="error" role="alert">{error.message}</p>
        {error.status !== 404 && <button type="button" className="secondary" onClick={() => {
          setError(null);
          setAttempt((value) => value + 1);
        }}>{t("Tentar novamente")}</button>}
      </> : <p role="status">{t("Buscando mensagem original…")}</p>}
    </Modal>
  );
}
