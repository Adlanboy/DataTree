import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

const path = "/me/notification-preferences";
const options = [
  ["like", "Curtidas"],
  ["comment", "Comentários"],
  ["repost", "Reposts"],
  ["follow", "Novos seguidores"],
  ["message", "Mensagens"],
];

export default function NotificationPreferences({ onFlash }) {
  const { t } = useLanguage();
  const [saved, setSaved] = useState(null);
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api(path, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      if (!options.every(([type]) => typeof data?.[type] === "boolean"))
        return setError({ label: "Não deu pra carregar as preferências de notificação." });
      setSaved(data);
      setValues(data);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [attempt]);

  const changes = saved && options.map(([type]) => type).filter((type) => saved[type] !== values[type]);
  async function save(event) {
    event.preventDefault();
    if (busy || !changes?.length) return;
    setBusy(true);
    setError("");
    try {
      const data = await api(path, {
        method: "PATCH",
        body: JSON.stringify(Object.fromEntries(changes.map((type) => [type, values[type]]))),
      });
      setSaved(data);
      setValues(data);
      onFlash(t("Preferências de notificação salvas."));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings card notification-preferences" aria-labelledby="notification-preferences-title">
      <h2 id="notification-preferences-title" tabIndex={-1}>{t("Preferências de notificação")}</h2>
      <p>{t("Escolha quais avisos novos aparecem na central. Isso não apaga avisos antigos nem impede que as mensagens cheguem ao chat.")}</p>
      {error && <p className="error" role="alert">{error.label ? t(error.label) : error}</p>}
      {saved ? (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>{t("Receber avisos de")}</legend>
            {options.map(([type, label]) => (
              <label key={type}>
                <input type="checkbox" checked={values[type]}
                  onChange={(event) => setValues({ ...values, [type]: event.target.checked })} />
                {t(label)}
              </label>
            ))}
          </fieldset>
          <button className="secondary" disabled={busy || !changes.length}>{t(busy ? "Salvando…" : "Salvar notificações")}</button>
        </form>
      ) : error
        ? <button className="secondary" onClick={() => setAttempt((current) => current + 1)}>{t("Tentar de novo")}</button>
        : <p role="status">{t("Carregando preferências de notificação…")}</p>}
    </section>
  );
}
