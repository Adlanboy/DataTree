import { ChatReportQueue } from "./ChatReports.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { ReportQueue } from "./Reports.jsx";

export const titleLabel = (title) => title === "usuario" || !title ? "usuário" : title;
export function TitleBadge({ title }) {
  return <small className={`title-badge title-${title || "usuario"}`}>{titleLabel(title)}</small>;
}

function AccountActions({ account, user, onChange, onFlash }) {
  const [reason, setReason] = useState(""), [days, setDays] = useState(3), [busy, setBusy] = useState(false);
  const canManage = user.id !== account.id && account.title !== "dev" &&
    (user.title === "dev" || (user.title === "staff" && account.title === "usuario"));
  const suspended = account.suspendedUntil && Date.parse(account.suspendedUntil) > Date.now();
  const act = async (action) => {
    if (busy || !reason.trim()) return;
    if (action === "ban" && !confirm(`Banir @${account.username}? O acesso será bloqueado sem prazo.`)) return;
    setBusy(true);
    try {
      const titleAction = action === "staff" || action === "usuario";
      await api(`/moderation/users/${account.id}/${titleAction ? "title" : "penalty"}`, {
        method: titleAction ? "PATCH" : "POST",
        body: JSON.stringify(titleAction ? { title: action, reason } : { action, days: Number(days), reason }),
      });
      setReason("");
      await onChange();
      onFlash("Conta atualizada.");
    } catch (e) { onFlash(e.message); }
    finally { setBusy(false); }
  };
  return <article className="card moderation-account">
    <div><b>{account.name}</b> <TitleBadge title={account.title} /><div>@{account.username}</div></div>
    <p>{account.banned ? "Banido" : suspended ? `Suspenso até ${new Date(account.suspendedUntil).toLocaleString("pt-BR")}` : "Acesso ativo"}</p>
    {account.penaltyReason && (account.banned || suspended) && <p>Motivo: {account.penaltyReason}</p>}
    {canManage && <fieldset disabled={busy}>
      <label>Motivo da ação<input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Informe o motivo" /></label>
      <label>Dias de suspensão<input type="number" min="1" max="365" step="1" value={days} onChange={(e) => setDays(e.target.value)} /></label>
      <div className="moderation-actions">
        <button className="secondary" disabled={!reason.trim() || !Number.isInteger(Number(days)) || days < 1 || days > 365 || account.banned} onClick={() => act("suspend")}>Suspender</button>
        {user.title === "dev" && <button className="danger" disabled={!reason.trim() || account.banned} onClick={() => act("ban")}>Banir</button>}
        {(account.banned || suspended) && (user.title === "dev" || !account.banned) && <button className="secondary" disabled={!reason.trim()} onClick={() => act("clear")}>Restaurar acesso</button>}
        {user.title === "dev" && <button className="secondary" disabled={!reason.trim()} onClick={() => act(account.title === "staff" ? "usuario" : "staff")}>{account.title === "staff" ? "Retirar staff" : "Dar staff"}</button>}
      </div>
    </fieldset>}
  </article>;
}

export default function Moderation({ user, onFlash }) {
  const [query, setQuery] = useState(""), [accounts, setAccounts] = useState([]), [logs, setLogs] = useState([]),
    [loading, setLoading] = useState(true), [error, setError] = useState("");
  const requestId = useRef(0);
  const load = async (signal) => {
    const current = ++requestId.current;
    setLoading(true); setError("");
    try {
      const [rows, history] = await Promise.all([
        api(`/moderation/users?q=${encodeURIComponent(query)}`, { signal }), api("/moderation/log", { signal }),
      ]);
      if (!signal?.aborted && current === requestId.current) { setAccounts(rows); setLogs(history); }
    } catch (e) { if (!signal?.aborted && current === requestId.current) setError(e.message); }
    finally { if (!signal?.aborted && current === requestId.current) setLoading(false); }
  };
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => { controller.abort(); requestId.current++; };
  }, [query]);
  return <>
    <div className="page-title"><div><div className="eyebrow">CONTROLE DE ACESSO</div><h1>Moderação</h1></div><TitleBadge title={user.title} /></div>
    <p>Suspensões bloqueiam o acesso à aplicação e expiram automaticamente. Dev gerencia staff e banimentos; staff modera usuários comuns.</p>
    <ChatReportQueue onHistory={load}/>
    <ReportQueue onFlash={onFlash} onHistory={load} />
    <label className="moderation-search">Buscar conta<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome ou @usuário" /></label>
    {error && <div className="error" role="alert">{error}<button onClick={() => load()}>Tentar novamente</button></div>}
    {loading ? <div className="empty">Carregando contas…</div> : <div className="moderation-grid">{accounts.map((account) => <AccountActions key={account.id} account={account} user={user} onChange={load} onFlash={onFlash} />)}{!accounts.length && <div className="empty">Nenhuma conta encontrada.</div>}</div>}
    <h2 className="subsection-title">Histórico de moderação</h2>
    <div className="moderation-history">{logs.map((entry) => <div className="card" key={entry.id}><b>@{entry.actor} → @{entry.target}</b><p>{({ suspend: "Suspensão", ban: "Banimento", clear: "Acesso restaurado", "title:staff": "Título staff concedido", "title:usuario": "Título staff retirado", "remove-post": "Publicação removida", "close-reports": "Denúncias encerradas", "remove-comment": "Comentário removido", "close-comment-reports": "Denúncias de comentário encerradas" })[entry.action] || entry.action} · {new Date(entry.created_at).toLocaleString("pt-BR")}</p><p>{entry.reason}</p></div>)}{!logs.length && <p>Nenhuma ação registrada.</p>}</div>
  </>;
}
