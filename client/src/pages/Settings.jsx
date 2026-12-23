import { LanguagePicker, useLanguage } from "../Locale.jsx";
import React from "react";
import { api } from "../api.js";
import ChatSettings from "../ChatSettings.jsx";
import AccountExport from "../AccountExport.jsx";
import ConnectionCheck from "../ConnectionCheck.jsx";
import NotificationPreferences from "../NotificationPreferences.jsx";
import FeedMutes from "../FeedMutes.jsx";
import InstallApp from "../InstallApp.jsx";
import { Security } from "../Security.jsx";
import { NativeSettings } from "../native.jsx";
import { Preferences } from "../Preferences.jsx";
import { PageTitle } from "./Shared.jsx";

function Settings({ appearanceState, user, onUser, onFlash, onLogout, theme, onThemeChange, onOpenProfile, onOpenGuide, installApp, online }) {
  const { t } = useLanguage();
  const needsCoordinates = !user.showOnMap && (user.latitude == null || user.longitude == null);
  return (
    <>
      <PageTitle kicker="CONTA" title="Configurações" />
      <section className="settings card appearance-settings" aria-labelledby="appearance-title">
        <h2 id="appearance-title">{t("Aparência")}</h2>
        <LanguagePicker />
        <p>{t("Escolha o tema do DataTree neste navegador.")}</p>
        <div className="theme-options" role="group" aria-label={t("Tema")}>
          {[["light", "Modo claro", "☀"], ["dark", "Modo escuro", "☾"],
            ["amoled","AMOLED","●"], ["system", "Seguir o dispositivo", "◐"]].map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              className="theme-option"
              aria-pressed={theme === value}
              onClick={() => onThemeChange(value)}
            >
              <span className={`theme-sample theme-sample-${value}`} aria-hidden="true"><i /></span>
              <span><span aria-hidden="true">{icon} </span>{t(label)}</span>
            </button>
          ))}
        </div>
        <Preferences state={appearanceState} user={user}/>
      </section>
      <Security user={user} onLogout={onLogout}/>
      {window.Capacitor?.isNativePlatform?.() ? <NativeSettings user={user}/> : <InstallApp state={installApp} />}
      <NotificationPreferences onFlash={onFlash} />
      <FeedMutes onFlash={onFlash} />
      <ChatSettings onFlash={onFlash} />
      <AccountExport onFlash={onFlash} />
      <section className="settings card" aria-labelledby="guide-settings-title">
        <h2 id="guide-settings-title">{t("Ajuda")}</h2>
        <p>{t("Saiba por onde começar no DataTree.")}</p>
        <button className="secondary" onClick={onOpenGuide}>{t("Abrir guia de primeiros passos")}</button>
        <ConnectionCheck online={online} />
      </section>
      <div className="settings card">
        <h2>{t("Privacidade e perfil")}</h2>
        <p>{user.identity?.location?.age === "minor"
          ? t("Seu perfil é privado e a localização está desativada pela proteção de menores.")
          : t("Você controla o que aparece na busca e no mapa.")}</p>
        <button disabled={user.identity?.location?.age === "minor"}
          className="secondary"
          onClick={async () => {
            try {
              const d = await api("/me/profile", {
                method: "PATCH",
                body: JSON.stringify({
                  publicProfile: !user.publicProfile,
                }),
              });
              onUser(d);
              onFlash(t("Privacidade atualizada."));
            } catch (e) {
              onFlash(e.message);
            }
          }}
        >
          {user.publicProfile
            ? t("Ocultar perfil da busca")
            : t("Tornar perfil público")}
        </button>
        <button
          className="secondary"
          disabled={!user.publicProfile}
          onClick={async () => {
            if (needsCoordinates) {
              onOpenProfile();
              return;
            }
            try {
              const d = await api("/me/profile", {
                method: "PATCH",
                body: JSON.stringify({
                  showOnMap: !user.showOnMap,
                }),
              });
              onUser(d);
              onFlash(t("Mapa atualizado."));
            } catch (e) {
              onFlash(e.message);
            }
          }}
        >
          {user.showOnMap ? t("Sair do mapa") : needsCoordinates ? t("Configurar localização no perfil") : t("Aparecer no mapa")}
        </button>
        <div className="security">
          <b>{t("Conta")}</b>
          <span>{user.email || t("Email protegido")}</span>
          <button className="secondary" onClick={onLogout}>
            {t("Sair da conta")}
          </button>
        </div>
      </div>
    </>
  );
}

export { Settings };
