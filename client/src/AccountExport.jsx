import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { downloadFile } from "./api.js";

export default function AccountExport({ onFlash }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);

  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      await downloadFile({
        downloadUrl: "/api/me/export",
        name: `datatree-dados-${new Date().toISOString().slice(0, 10)}.json`,
      }, { signal: controller.signal, cache: "no-store" });
      if (!controller.signal.aborted) onFlash(t("Download dos dados iniciado."));
    } catch (error) {
      if (!controller.signal.aborted) onFlash(error.message);
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="settings card" aria-labelledby="account-export-title">
      <h2 id="account-export-title">{t("Seus dados")}</h2>
      <p id="account-export-details">{t("Baixe um JSON com seu perfil, publicações, rascunho, mensagens enviadas e atividade da conta, incluindo conversas fixadas e silenciadas. A lista de arquivos não inclui os anexos. Guarde a cópia em local seguro.")}</p>
      <button type="button" className="secondary" disabled={busy} aria-describedby="account-export-details" onClick={download}>
        {busy ? t("Preparando cópia…") : t("Baixar meus dados")}
      </button>
    </section>
  );
}
