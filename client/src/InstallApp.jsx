import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";

export function useInstallApp() {
  const offer = useRef(null);
  const opening = useRef(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [installed, setInstalled] = useState(() =>
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone),
  );

  useEffect(() => {
    function remember(event) {
      if (typeof event.prompt !== "function") return;
      event.preventDefault();
      offer.current = event;
      setAvailable(true);
      setStatus("");
    }
    function finish() {
      offer.current = null;
      setAvailable(false);
      setInstalled(true);
    }
    window.addEventListener("beforeinstallprompt", remember);
    window.addEventListener("appinstalled", finish);
    return () => {
      window.removeEventListener("beforeinstallprompt", remember);
      window.removeEventListener("appinstalled", finish);
    };
  }, []);

  async function prompt() {
    const event = offer.current;
    if (!event || opening.current || installed) return;
    opening.current = true;
    offer.current = null;
    setAvailable(false);
    setStatus("");
    setBusy(true);
    try {
      const result = await event.prompt();
      const choice = result ?? await event.userChoice;
      setStatus(choice?.outcome === "accepted"
        ? "Confirmação recebida pelo navegador."
        : "Instalação dispensada. Você pode continuar usando o DataTree aqui.");
    } catch {
      setStatus("O navegador não abriu a opção de instalação.");
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }
  return { available, busy, installed, status, prompt };
}

export default function InstallApp({ state }) {
  const { t } = useLanguage();
  const { available, busy, installed, status, prompt } = state;
  return <section className="settings card install-app-settings" aria-labelledby="install-app-title">
    <h2 id="install-app-title">{t("Aplicativo")}</h2>
    {installed ? <p>{t("O DataTree já está instalado neste navegador.")}</p> : <>
      <p>{t("Instale o DataTree para abrir pelo ícone na tela inicial, sem precisar procurar a aba.")}</p>
      {(available || busy) ?
        <button className="secondary" type="button" onClick={prompt} disabled={busy}>
          {t(busy ? "Aguardando confirmação…" : "Instalar DataTree")}
        </button>
        : !status && <p>{t("O botão aparece aqui quando o navegador oferece a instalação.")}</p>}
      {status && <p role="status">{t(status)}</p>}
    </>}
  </section>;
}
