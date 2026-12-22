import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";

const messages = {
  pending: "Verificando o servidor do DataTree…",
  ready: "O servidor do DataTree está respondendo.",
  offline: "O dispositivo está sem conexão. Reconecte-se antes de tentar de novo.",
  unavailable: "O servidor do DataTree não respondeu. Se estiver usando o piloto local, confira se ele está rodando e se o endereço está correto.",
  unexpected: "O endereço respondeu, mas não confirmou o servidor do DataTree. Confira o endereço e a configuração do proxy.",
  timeout: "O servidor demorou para responder. Verifique a conexão ou tente novamente.",
};

export default function ConnectionCheck({ online = true }) {
  const { t } = useLanguage();
  const [result, setResult] = useState(null);
  const active = useRef(null);
  useEffect(() => () => {
    const pending = active.current;
    if (pending) {
      active.current = null;
      clearTimeout(pending.timer);
      pending.controller.abort();
    }
  }, []);

  async function check() {
    if (active.current) return;
    if (!online || navigator.onLine === false) {
      setResult("offline");
      return;
    }
    const controller = new AbortController();
    const pending = { controller, timer: null };
    active.current = pending;
    setResult("pending");
    pending.timer = setTimeout(() => {
      if (active.current !== pending) return;
      active.current = null;
      controller.abort();
      setResult(navigator.onLine === false ? "offline" : "timeout");
    }, 5000);
    const show = (state) => { if (active.current === pending) setResult(state); };
    try {
      const response = await fetch("/api/health", {
        cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
      });
      if (!response.ok) {
        show("unavailable");
        return;
      }
      const data = await response.json().catch(() => null);
      show(data?.ok === true && data.service === "datatree-api" ? "ready" : "unexpected");
    } catch {
      show(navigator.onLine === false ? "offline" : "unavailable");
    } finally {
      clearTimeout(pending.timer);
      if (active.current === pending) active.current = null;
    }
  }

  return (
    <section aria-labelledby="connection-check-title">
      <h3 id="connection-check-title">{t("Conexão com o servidor")}</h3>
      <button type="button" className="secondary" disabled={result === "pending"} onClick={check}>
        {t("Testar conexão")}
      </button>
      <p role="status">{t(messages[result] || "")}</p>
    </section>
  );
}
