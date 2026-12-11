import React, { useRef, useState } from "react";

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
      <label>Link do perfil
        <input ref={field} type="url" readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="primary" onClick={copy}>Copiar link</button>
      {status && <p role="status">{status}</p>}
    </Modal>
  );
}
