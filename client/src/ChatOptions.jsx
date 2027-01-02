import { useLanguage } from "./Locale.jsx";
import React from "react";

export default function ChatOptions({ Modal, name, conversation, self, blocked, optionsBusy, blockBusy,
  online, onOption, onBlock, onClose, children }) {
  const { t } = useLanguage();
  return (
    <Modal title={t("Opções da conversa")} onClose={onClose} className="chat-options">
      <p>{name}</p>
      {conversation && <section aria-label={t("Organização")}>
        <button className="secondary" type="button" disabled={optionsBusy || !online} onClick={() => onOption("pin")}>
          {conversation.pinned ? t("Desafixar conversa") : t("Fixar conversa")}
        </button>
        <small>{t("A conversa só muda de posição na tua lista.")}</small>
      </section>}
      {conversation && !self && <section aria-label={t("Notificações")}>
        <button className="secondary" type="button" disabled={optionsBusy || !online} onClick={() => onOption("mute")}>
          {conversation.muted ? t("Reativar avisos") : t("Silenciar avisos")}
        </button>
        <small>{t("Silenciar pausa os avisos, mas as mensagens continuam chegando.")}</small>
      </section>}
      {!self && <section aria-label={t("Privacidade")}>
        <button className="secondary" type="button" disabled={blockBusy || !online} onClick={onBlock}>
          {blocked ? t("Desbloquear mensagens") : t("Bloquear mensagens")}
        </button>
        <small>{t("O bloqueio impede novas mensagens, mas não apaga o histórico.")}</small>
      </section>}
      {children}
    </Modal>
  );
}
