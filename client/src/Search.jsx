import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

const categories = [
  ["people", "Pessoas"],
  ["posts", "Publicações"],
  ["videos", "Vídeos"],
];

export default function Search({ query, category, onCategory, onProfile, onPost }) {
  const { t } = useLanguage();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const trimmed = query.trim();
  const ready = /[\p{L}\p{N}].*[\p{L}\p{N}]/su.test(trimmed);
  const current = result?.query === trimmed && result?.attempt === attempt ? result : null;
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await api(`/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ query: trimmed, attempt, data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ query: trimmed, attempt, error: error.message });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, ready, attempt]);

  const filters = category === "all" ? categories : categories.filter(([id]) => id === category);
  const hasResults = current?.data && filters.some(([id]) => current.data[id].length);
  return (
    <section className="global-search">
      <div className="page-title"><div><div className="eyebrow">{t("DESCOBRIR")}</div><h1>{t("Buscar no DataTree")}</h1></div></div>
      <div className="tabs search-filters" role="group" aria-label={t("Tipo do resultado")}>
        {[["all", "Tudo"], ...categories].map(([id, label]) => (
          <button className={category === id ? "active" : ""} aria-pressed={category === id}
            key={id} type="button" onClick={() => onCategory(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      {!ready ? <p className="empty">{t("Digite pelo menos duas letras ou números na barra de busca.")}</p>
        : !current ? <p className="empty" role="status">{t("Buscando…")}</p>
          : current.error ? <div className="error" role="alert">
            {current.error} <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar novamente")}</button>
          </div>
            : !hasResults ? <p className="empty" role="status">{t("Não encontrei resultados. Tente outra palavra ou categoria.")}</p>
              : filters.filter(([id]) => current.data[id].length).map(([id, label]) => (
                <section className="search-group" key={id} aria-label={t(label)}>
                  <h2>{t(label)}</h2>
                  <ul>
                    {current.data[id].map((item) => (
                      <li key={item.id}>
                        {id === "people" ? (
                          <button className="search-result" onClick={() => onProfile(item)}>
                            <span className="search-result-icon" aria-hidden="true">{item.name.slice(0, 2).toUpperCase()}</span>
                            <span><strong>{item.name}</strong><small>@{item.username}{item.role ? ` · ${item.role}` : ""}</small></span>
                            <span aria-hidden="true">›</span>
                          </button>
                        ) : (
                          <button className="search-result" onClick={() => onPost(item)}>
                            <span className="search-result-icon" aria-hidden="true">{id === "videos" ? "▷" : "≡"}</span>
                            <span><strong>{item.excerpt}</strong><small>{item.author} · @{item.username}</small></span>
                            <span aria-hidden="true">›</span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
    </section>
  );
}
