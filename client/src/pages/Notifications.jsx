import { useLanguage } from "../Locale.jsx";
import { notificationText } from "../notificationText.js";
import React, { useState } from "react";
import { fmtDate, PageTitle } from "./Shared.jsx";

const notificationFilters = [
  ["all", "Todos os tipos"], ["comment", "Comentários"], ["message", "Mensagens"],
  ["like", "Curtidas"], ["follow", "Novos seguidores"], ["repost", "Reposts"],
];

function Notifications({ items, unreadCount, filter, onFilter, onMarkAll, older, olderBusy, onOlder, online,
  onOpenNotification, onMarkNotification, onFlash, onPreferences }) {
  const { t, locale } = useLanguage();
  const [busy, setBusy] = useState(false);
  const visible = items.filter((notice) => (filter.type === "all" || filter.type === notice.type) &&
    (!filter.unread || !notice.read));
  const read = async () => {
    setBusy(true);
    try {
      await onMarkAll();
    } catch (e) {
      onFlash(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageTitle kicker="ATIVIDADE" title="Notificações">
        <div className="notification-header-actions">
          <button type="button" className="secondary" onClick={onPreferences}>{t("Preferências")}</button>
          <button
            className="secondary"
            disabled={busy || !unreadCount}
            onClick={read}
          >
            {busy ? t("Atualizando…") : t("Marcar todas como lidas")}
          </button>
        </div>
      </PageTitle>
      <div className="notification-filters" role="group" aria-label={t("Filtrar notificações")}>
        <label>{t("Tipo de aviso")}
          <select value={filter.type} onChange={(event) => onFilter({ ...filter, type: event.target.value })}>
            {notificationFilters.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        <label className="notification-unread-only">
          <input type="checkbox" checked={filter.unread}
            onChange={(event) => onFilter({ ...filter, unread: event.target.checked })} />
          {t("Só não lidas")}
        </label>
      </div>
      <div className="notification-list">
        {visible.map((n) => {
          const label = n.target?.kind === "post" ? (n.target.commentId ? t("Ver comentário") : n.target.comments ? t("Ver comentários") : t("Ver publicação"))
            : n.target?.kind === "space" ? t("Abrir espaço") : n.target?.kind === "chat" ? t("Abrir conversa")
            : n.target?.kind === "profile" ? t("Ver perfil") : null;
          return (
            <article className={`notification ${n.read ? "" : "unread"}`} key={n.id}>
              <span aria-hidden="true">{n.type === "message" ? "✉" : n.type === "follow" ? "＋" : "♡"}</span>
              <div className="notification-content">
                <div>
                  {n.actor?.username && n.target?.kind !== "profile" ? <>
                    <button className="notification-actor" onClick={() => onOpenNotification({
                      ...n, target: { kind: "profile", person: n.actor },
                    })}>{n.actor.name}</button>{" "}
                  </> : n.actor?.name && <b>{n.actor.name} </b>}
                  {notificationText(n, locale)}
                </div>
                <small>{fmtDate(n.createdAt,locale)}{!n.read && " · " + t("Não lida")}</small>
                <div className="notification-row-actions">
                  {label && <button className="secondary" onClick={() => onOpenNotification(n)}>{label}</button>}
                  {!n.read && <button className="secondary" onClick={() => onMarkNotification(n)}>{t("Marcar como lida")}</button>}
                </div>
              </div>
            </article>
          );
        })}
        {!visible.length && <div className="empty" role="status">
          {items.length && older ? t("Nenhum aviso carregado com esses filtros.") : items.length
            ? t("Nenhuma notificação com esses filtros.") : t("Nenhuma notificação por enquanto.")}
        </div>}
      </div>
      {older && <button type="button" className="secondary notification-load-older" disabled={olderBusy || !online}
        onClick={onOlder}>{olderBusy ? t("Carregando avisos…") : t("Carregar avisos anteriores")}</button>}
    </>
  );
}

export { Notifications };
