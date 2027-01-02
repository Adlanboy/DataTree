import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api.js";

const labels = {
  spam: "Spam ou golpe",
  harassment: "Assédio ou ofensa",
  inappropriate: "Conteúdo impróprio",
  other: "Outro motivo",
};

export function ReportDialog({ Modal, post, comment, onClose, onSent }) {
  const { t } = useLanguage();
  const [category, setCategory] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (!category || (category === "other" && !details.trim()) || busy) return;
    setBusy(true);
    setError("");
    try {
      const root = `/posts/${encodeURIComponent(post.id)}`;
      await api(comment ? `${root}/comments/${encodeURIComponent(comment.id)}/report` : `${root}/report`, {
        method: "POST", body: JSON.stringify({ category, details }),
      });
      onSent();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return createPortal(
    <Modal title={t(comment ? "Denunciar comentário" : "Denunciar publicação")} busy={busy} onClose={onClose}>
      <form className="report-form" onSubmit={submit}>
        <p>{t("Só a moderação pode ler a denúncia. Seu nome não aparece na fila. Evite colocar dados pessoais nos detalhes.")}</p>
        <label>{t("Motivo")}
          <select value={category} onChange={(event) => setCategory(event.target.value)} required disabled={busy}>
            <option value="">{t("Escolha um motivo")}</option>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        <label>{t(category === "other" ? "Detalhes obrigatórios" : "Detalhes (opcional)")}
          <textarea maxLength={500} required={category === "other"} value={details}
            disabled={busy} onChange={(event) => setDetails(event.target.value)} />
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        <button type="submit" className="primary" disabled={busy || !category || (category === "other" && !details.trim())}>
          {t(busy ? "Enviando…" : "Enviar denúncia")}
        </button>
      </form>
    </Modal>, document.body,
  );
}

function Review({ item, onReviewed }) {
  const { t } = useLanguage();
  const isComment = item.kind === "comment";
  const subject = t(isComment ? "Remover comentário" : "Remover publicação");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function review(action) {
    if (busy || !reason.trim()) return;
    if (action === "remove" && !confirm(t(isComment ? "Remover este comentário? As respostas ficam." : "Remover esta publicação?"))) return;
    setBusy(true);
    setError("");
    try {
      const queue = isComment ? "comment-reports" : action === "remove" ? "posts" : "reports";
      await api(`/moderation/${queue}/${encodeURIComponent(item.id)}/${action}`, {
        method: "POST", body: JSON.stringify({ reason }),
      });
      onReviewed(item, action);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="card report-review">
      <header><strong>@{item.author}</strong> <span>{item.count} {t(item.count === 1 ? "denúncia" : "denúncias")}</span>{isComment && <small> · {t("Comentário")}</small>}</header>
      {item.excerpt === null ? <p>{t(isComment ? "O perfil está privado. A fila não exibe o conteúdo do comentário." : "O perfil está privado. A fila não exibe o conteúdo da publicação.")}</p>
        : <p>{item.excerpt || t("Publicação sem texto.")}</p>}
      <ul>{item.reports.map((report, index) => <li key={index}>
        <b>{t(labels[report.category] || "Outro motivo")}</b>{report.details && <p>{report.details}</p>}
        {report.excerpt != null && report.excerpt !== item.excerpt &&
          <p><small>{t("Trecho no momento da denúncia")}: {report.excerpt || t("(sem texto)")}</small></p>}
      </li>)}</ul>
      {item.reports.length < item.count && <small>{t("Mostrando as primeiras {count} denúncias.").replace("{count}", item.reports.length)}</small>}
      {item.canReview ? (
        <div className="report-form">
          <label>{t("Motivo da revisão")}
            <input maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} />
          </label>
          {error && <div className="error" role="alert">{error}</div>}
          <div className="moderation-actions">
            <button className="secondary" disabled={busy || !reason.trim()} onClick={() => review("close")}>{t("Encerrar sem remover")}</button>
            <button className="danger" disabled={busy || !reason.trim()} onClick={() => review("remove")}>{subject}</button>
          </div>
        </div>
      ) : <small>{t(isComment ? "Seu papel não permite decidir sobre este comentário." : "Seu papel não permite decidir sobre esta publicação.")}</small>}
    </article>
  );
}

export function ReportQueue({ onFlash, onHistory }) {
  const { t } = useLanguage();
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    api("/moderation/reports", { signal }).then((rows) => {
      if (!signal.aborted) {
        if (!Array.isArray(rows)) return setError({ label: "Não foi possível ler a fila de denúncias." });
        setItems(rows);
      }
    }).catch((failure) => {
      if (!signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  function reviewed(item, action) {
    setItems((rows) => rows.filter((row) => row.id !== item.id || row.kind !== item.kind));
    // Refresh so that the next waiting item becomes available too.
    setRevision((n) => n + 1);
    onHistory();
    onFlash(t(item.kind === "comment"
      ? action === "remove" ? "Comentário removido." : "Denúncias encerradas. O comentário continua visível."
      : action === "remove" ? "Publicação removida." : "Denúncias encerradas. A publicação continua no ar."));
  }

  return (
    <section className="report-queue">
      <div className="page-title"><h2>{t("Fila de denúncias")}</h2>
        <button className="secondary" onClick={() => setRevision((n) => n + 1)} disabled={loading}>{t("Atualizar fila")}</button>
      </div>
      {loading && !items.length && <p role="status">{t("Carregando fila…")}</p>}
      {error && <p className="error" role="alert">{error.label ? t(error.label) : error}</p>}
      {!loading && !items.length && !error && <p>{t("Nenhuma denúncia aguardando revisão.")}</p>}
      {items.map((item) => <Review key={`${item.kind || "post"}:${item.id}`} item={item} onReviewed={reviewed} />)}
    </section>
  );
}
