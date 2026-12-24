import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { english } from "./english.js";
import "./interaction.css";

const key = "datatree_language";
const supported = (language) => language === "en" ? "en" : "pt-BR";
const fallback = { locale: "pt-BR", t: (label) => label };
const Context = createContext(fallback);
export const useLanguage = () => useContext(Context);

// Translate only known interface copy. Never transform user text, API errors,
// input values or arbitrary DOM nodes.
export function LocaleProvider({ children }) {
  const [locale, setLocale] = useState(() => {
    try { return supported(localStorage.getItem(key)); } catch { return fallback.locale; }
  });
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    function sync(event) {
      if (event.key === key || event.key === null) setLocale(supported(event.newValue));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const language = useMemo(() => ({
    locale,
    t(label) {
      return locale === "en" && Object.hasOwn(english, label) ? english[label] : label;
    },
    choose(value) {
      const next = supported(value);
      setLocale(next);
      try { localStorage.setItem(key, next); } catch { /* Still usable until the next reload. */ }
    },
  }), [locale]);
  return <Context.Provider value={language}>{children}</Context.Provider>;
}

// A request can finish after the language changes. Resolve local labels on
// render and keep server messages and user-supplied details verbatim.
export function StatusLabel({ label, children }) {
  const { t } = useLanguage();
  return <>{t(label)}{children}</>;
}

// Fetch rejects on network failure. HTTP errors instead carry server copy,
// which may include a moderator's explanation and must stay literal.
export function requestNotice(error) {
  return error instanceof TypeError && !error.status
    ? <StatusLabel label="Não foi possível conectar ao DataTree." />
    : error.message;
}

export function LanguagePicker() {
  const { t, locale, choose } = useLanguage();
  return <label className="dt-language">{t("Idioma")}
    <select value={locale} onChange={(event) => choose(event.target.value)}>
      <option value="pt-BR" lang="pt-BR">Português (Brasil)</option>
      <option value="en" lang="en">English</option>
    </select>
  </label>;
}
