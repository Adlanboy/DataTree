import {useLanguage} from "./Locale.jsx";
import React, { useState } from "react";
import { api } from "./api.js";

export function ChatReport({ message, onClose, onFlash }) {
  const { t } = useLanguage();
  const [details,setDetails] = useState(""), [includeText,setInclude] = useState(false);
  const [error,setError] = useState(""), [busy,setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await api("/messages/item/"+encodeURIComponent(message.id)+"/report",{
        method:"POST", body:JSON.stringify({details,includeText}),
      });
      onClose(); onFlash(t("Denúncia enviada para revisão."));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <details>
    <summary>{t("Denunciar mensagem")}</summary>
    <p>{t("A moderação receberá o motivo e o nome do remetente. Mídias, texto protegido e mensagens temporárias ficam de fora.")}</p>
    <label>{t("Motivo da denúncia")}<textarea maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)}/></label>
    {message.text && !message.expires_at && <label className="chat-option-check">
      <input type="checkbox" checked={includeText} onChange={(e) => setInclude(e.target.checked)}/>
      {t("Compartilhar também os primeiros 500 caracteres com a moderação")}</label>}
    <button type="button" disabled={busy || !details.trim()} className="secondary" onClick={submit}>{t("Enviar denúncia")}</button>
    {error && <p role="alert">{error}</p>}
  </details>;
}

function Item({ row, done }) {
  const { t, locale } = useLanguage();
  const [reason,setReason]=useState(""), [busy,setBusy]=useState(false), [error,setError]=useState("");
  async function submit(action) {
    if (action==="remove" && !window.confirm(t("Remover a mensagem para ambos?"))) return;
    setBusy(true);
    try {
      await api("/moderation/chat-reports/"+row.id,{method:"POST",body:JSON.stringify({action,reason})});
      done(row.id);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <article className="card">
    <strong>@{row.username} · {new Date(row.created_at).toLocaleString(locale)}</strong>
    <p>{row.details}</p>
    {row.excerpt && <blockquote>{row.excerpt}</blockquote>}
    <label>{t("Motivo público para a equipe, sem dados privados")}<input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)}/></label>
    <div className="moderation-actions">
      <button className="secondary" disabled={busy||!reason.trim()} onClick={() => submit("close")}>{t("Encerrar revisão")}</button>
      <button className="danger" disabled={busy||!reason.trim()} onClick={() => submit("remove")}>{t("Remover mensagem")}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </article>;
}

export function ChatReportQueue({ onHistory }) {
  const { t } = useLanguage();
  const [rows,setRows] = useState(null), [error,setError] = useState("");
  async function load() {
    setError("");
    try { setRows(await api("/moderation/chat-reports")); }
    catch (error) { setError(error.message); }
  }
  return <details className="card" onToggle={(e) => { if (e.currentTarget.open) load(); else setRows(null); }}>
    <summary>{t("Denúncias de mensagens")}</summary>
    {error && <p role="alert">{error}</p>}
    {rows?.length===0 && <p>{t("Nenhuma denúncia de mensagem pendente.")}</p>}
    {rows?.map((row) => <Item key={row.id} row={row} done={(id) => {
      setRows((list) => list?.filter((r) => r.id!==id));onHistory();
    }}/>)}
  </details>;
}
