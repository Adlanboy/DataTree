import React from "react";

export default function ChatOptions({ Modal, name, conversation, self, blocked, optionsBusy, blockBusy,
  online, onOption, onBlock, onClose, children }) {
  return (
    <Modal title="Opções da conversa" onClose={onClose} className="chat-options">
      <p>{name}</p>
      {conversation && <section aria-label="Organização">
        <button className="secondary" type="button" disabled={optionsBusy || !online} onClick={() => onOption("pin")}>
          {conversation.pinned ? "Desafixar conversa" : "Fixar conversa"}
        </button>
        <small>A conversa só muda de posição na tua lista.</small>
      </section>}
      {conversation && !self && <section aria-label="Notificações">
        <button className="secondary" type="button" disabled={optionsBusy || !online} onClick={() => onOption("mute")}>
          {conversation.muted ? "Reativar avisos" : "Silenciar avisos"}
        </button>
        <small>Silenciar pausa os avisos, mas as mensagens continuam chegando.</small>
      </section>}
      {!self && <section aria-label="Privacidade">
        <button className="secondary" type="button" disabled={blockBusy || !online} onClick={onBlock}>
          {blocked ? "Desbloquear mensagens" : "Bloquear mensagens"}
        </button>
        <small>O bloqueio impede novas mensagens, mas não apaga o histórico.</small>
      </section>}
      {children}
    </Modal>
  );
}
