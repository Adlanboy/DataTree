import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState, useSyncExternalStore } from "react";
import { api, token } from "./api.js";
import { bootNative, plugins, hapticsEnabled, hapticsSaved, saveHaptics, lightImpact, reducedMotion, watchMotion } from "./native-bridge.js";

bootNative();
const path = "/me/android-push";

async function register(push, session) {
  const listeners = [];
  let timeout;
  try {
    const registered = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("O registro demorou demais. Tente novamente.")), 20000);
      listeners.push(push.addListener("registration", ({ value }) => resolve(value)));
      listeners.push(push.addListener("registrationError", () => reject(new Error("Registro Android indisponível."))));
      push.register().catch(reject);
    });
    const value = await registered;
    if (!session || session !== token()) throw new Error("A sessão mudou.");
    await api(path, { method: "PUT", body: JSON.stringify({ token: value }) });
  } finally {
    clearTimeout(timeout);
    for (const listener of listeners) (await listener).remove();
  }
}

function HapticSettings() {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(hapticsEnabled);
  const [persisted, setPersisted] = useState(hapticsSaved);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);
  const reduced = useSyncExternalStore(watchMotion, reducedMotion);
  function change(event) {
    const next = event.target.checked;
    setPersisted(saveHaptics(next));
    setEnabled(next);
    setStatus("");
  }
  async function test() {
    setTesting(true);
    setStatus("");
    setStatus(await lightImpact() ? "Teste enviado ao Android." : "Vibração indisponível.");
    setTesting(false);
  }
  return <section className="settings card" aria-labelledby="haptics-title" data-haptic-controls="">
    <h2 id="haptics-title">{t("Resposta tátil")}</h2>
    <label className="check">
      <input type="checkbox" role="switch" checked={enabled} onChange={change} aria-describedby="haptics-help"/>
      {t("Vibrar ao navegar e confirmar ações neste aparelho")}
    </label>
    <p id="haptics-help">{reduced
      ? t("Vibração pausada enquanto o Android reduz o movimento.")
      : t("A preferência vale para todas as contas neste aparelho.")}</p>
    <button className="secondary" type="button" onClick={test} disabled={!enabled || reduced || testing}>
      {t("Testar vibração")}
    </button>
    {enabled && !reduced && status && <p role="status">{t(status)}</p>}
    {!persisted && <p role="alert">{t("Não foi possível salvar. A mudança vale só nesta sessão.")}</p>}
  </section>;
}

export function NativeSettings({ user }) {
  const { t } = useLanguage();
  const push = plugins()?.PushNotifications;
  const configured = Boolean(push && document.querySelector('meta[name="datatree-push"][content="fcm"]'));
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!configured) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(setSettings).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [configured, user.id]);

  async function toggle() {
    setBusy(true);
    setError("");
    const session = token();
    try {
      if (settings.enabled) {
        await api(path, { method: "DELETE" });
        setSettings({ ...settings, enabled: false });
        await push.unregister();
      } else {
        const permission = await push.requestPermissions();
        if (permission.receive !== "granted") throw new Error("O Android não permitiu notificações.");
        if (!session || token() !== session) return;
        await register(push, session);
        setSettings({ ...settings, enabled: true });
      }
    } catch (e) {
      setError(e.message || "Não foi possível alterar esta preferência.");
    } finally { setBusy(false); }
  }

  if (!plugins()) return null;
  return <>
    {plugins()?.Haptics?.impact && <HapticSettings/>}
    <section className="settings card" aria-labelledby="android-alerts">
      <h2 id="android-alerts">{t("Notificações do Android")}</h2>
      {!configured || (settings && !settings.available && !settings.enabled)
        ? <p>{t("As notificações do sistema estão indisponíveis nesta instalação. Os avisos continuam disponíveis no DataTree.")}</p>
        : settings && <>
          <p>{t("O Firebase Cloud Messaging do Google receberá o identificador deste dispositivo e um aviso genérico, sem nomes nem textos das conversas. A escolha vale para esta sessão.")}</p>
          <button type="button" className="secondary" onClick={toggle} disabled={busy}>
            {busy ? t("Salvando…") : settings.enabled ? t("Desativar avisos neste aparelho") : t("Ativar avisos neste aparelho")}
          </button>
        </>}
      {error && <p role="alert">{t(error)}</p>}
    </section>
  </>;
}
