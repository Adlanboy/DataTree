import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

export default function FileShare({ Modal, file, onClose }) {
  const { t, locale } = useLanguage();
  const [info, setInfo] = useState(null);
  const [link, setLink] = useState("");
  const [password, setPassword] = useState("");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const endpoint = `/files/${encodeURIComponent(file.id)}/share`;
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api(endpoint, { signal: controller.signal }).then((state) => {
      if (!controller.signal.aborted) setInfo(state);
    }).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [endpoint, attempt]);

  async function change(action) {
    if (busy || !info) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "revoke") {
        await api(endpoint, { method: "DELETE" });
        setInfo({ active: false, expiresAt: null });
        setLink("");
        setNotice("Link revogado.");
      } else {
        const data = await api(endpoint, {
          method: "POST", body: JSON.stringify({ hours, replace: info.active, ...(password && { password }) }),
        });
        setInfo({ active: true, expiresAt: data.expiresAt });
        setLink(new URL(data.path, window.location.origin).href);
        setPassword("");
        setNotice("Link criado.");
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link copiado.");
    } catch {
      setNotice("Selecione e copie o link no campo.");
    }
  }

  return (
    <Modal title={t("Link de download")} busy={busy} onClose={onClose}>
      <div className="file-share-form">
        <strong>{file.name}</strong>
        <p>{t("Quem tiver o link pode baixar o arquivo sem conta. Revogar não apaga cópias já baixadas.")}</p>
        {error && <div className="error" role="alert">{error}</div>}
        {!info && (error ? <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar novamente")}</button>
          : <p role="status">{t("Carregando o compartilhamento…")}</p>)}
        {info && <>
          {info.active && <p>{t("Link ativo até")} {new Date(info.expiresAt).toLocaleString(locale)}.</p>}
          {link ? <label>{t("Endereço para compartilhar")}
            <input value={link} readOnly aria-label={t("Endereço para compartilhar")} onFocus={(e) => e.target.select()} />
          </label> : info.active && <p>{t("O endereço só aparece quando é criado. Se gerar outro, o anterior deixa de funcionar.")}</p>}
          <label>{t("Senha opcional do link")}
            <input disabled={busy} value={password} autoComplete="new-password" type="password" minLength={10}
              onChange={(e) => setPassword(e.target.value)} placeholder={t("Pelo menos 10 caracteres")} />
          </label>
          <small>{t("A senha protege apenas este link. O arquivo continua público para usuários do DataTree.")}</small>
          <label>{t("Validade do próximo link")}
            <select aria-label={t("Validade do próximo link")} value={hours} disabled={busy} onChange={(e) => setHours(Number(e.target.value))}>
              <option value={1}>{t("1 hora")}</option>
              <option value={24}>{t("24 horas")}</option>
              <option value={168}>{t("7 dias")}</option>
            </select>
          </label>
          <div className="file-share-actions">
            <button className="primary" disabled={busy} onClick={() => change("create")}>{info.active ? t("Substituir link") : t("Gerar link")}</button>
            {link && <button className="secondary" disabled={busy} onClick={copy}>{t("Copiar link")}</button>}
            {info.active && <button className="secondary" disabled={busy} onClick={() => change("revoke")}>{t("Revogar link")}</button>}
          </div>
        </>}
        {notice && <p role="status">{t(notice)}</p>}
      </div>
    </Modal>
  );
}
