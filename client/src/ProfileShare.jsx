import React, { useRef, useState } from "react";

import { api } from "./api.js";
import { QRCodeSVG } from "qrcode.react";

export function sharedProfileUsername(search = window.location.search) {
  const value = new URLSearchParams(search).get("profile")?.toLowerCase();
  return value && /^[a-z0-9._-]{3,30}$/.test(value) ? value : null;
}

function profileLink(username) {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("profile", username);
  return url.href;
}

export default function ProfileShare({ username, Modal, onClose }) {
  const [status, setStatus] = useState("");
  const link = profileLink(username);
  const field = useRef(null);
  const [busy,setBusy] = useState(false);
  const [recipient,setRecipient] = useState("");
  async function send(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const person = await api(`/users/${encodeURIComponent(recipient.trim().replace(/^@/,""))}`);
      await api("/messages", { method: "POST", body: JSON.stringify({ to: person.id, text: `@${username}\n${link}` }) });
      setStatus(`Perfil enviado para @${person.username}.`);
      setRecipient("");
    } catch (error) {
      setStatus(error.message);
    } finally { setBusy(false); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link copiado.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus("Link selecionado. Copie pelo menu do aparelho.");
    }
  }
  return (
    <Modal title="Compartilhar perfil" className="profile-share" onClose={onClose}>
      <p>Quem receber o link precisa entrar no DataTree. Se o perfil ficar privado, o link deixa de abrir para outras contas.</p>
      <QRCodeSVG value={link} size={158} marginSize={4} className="profile-qr" title="QR Code do perfil" />
      <label>Link do perfil
        <input ref={field} type="url" readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="primary" onClick={copy}>Copiar link</button>
      <form className="discover-city" onSubmit={send}>
        <input aria-label="Enviar perfil para" placeholder="@destinatário" maxLength={31} required
          onChange={e => setRecipient(e.target.value)} value={recipient} />
        <button className="secondary" disabled={busy}>Enviar pelo chat</button>
      </form>
      {status && <p role="status">{status}</p>}
    </Modal>
  );
}
