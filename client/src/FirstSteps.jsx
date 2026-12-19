import { useLanguage } from "./Locale.jsx";
import React from "react";

const firstWeek = 7 * 24 * 60 * 60 * 1000;
const storageKey = (id) => `datatree_first_steps_hidden:${id}`;

export function showFirstSteps(user, now = Date.now()) {
  const age = now - Date.parse(user.createdAt);
  if (!(age >= 0 && age < firstWeek)) return false;
  try { return localStorage.getItem(storageKey(user.id)) !== "1"; }
  catch { return true; }
}

export function hideFirstSteps(id) {
  try { localStorage.setItem(storageKey(id), "1"); }
  catch { /* The guide can still be dismissed until the app closes. */ }
}

const steps = [
  ["profile", "Personalize seu perfil", "Adicione uma foto e conte um pouco sobre você.", "Abrir meu perfil"],
  ["explore", "Encontre gente para seguir", "Explore perfis e acompanhe quem te interessa.", "Abrir Explorar"],
  ["compose", "Escreva seu primeiro post", "Compartilhe algo no feed ou só salve um rascunho.", "Ir para o campo de publicação"],
  ["card", "Monte seu cartão de links", "Junte seus links em uma página. Só publique se quiser.", "Abrir meu cartão"],
];

export default function FirstSteps({ expanded, onOpen, onHide, onStep, headingRef }) {
  const { t } = useLanguage();
  return (
    <section className="first-steps card" aria-labelledby="first-steps-title">
      <div className="first-steps-top">
        <div>
          <h2 id="first-steps-title" ref={headingRef} tabIndex={-1}>{t("Primeiros passos")}</h2>
          <p>{t("Conheça o DataTree no seu ritmo.")}</p>
        </div>
        <div className="first-steps-actions">
          {!expanded && <button className="secondary" onClick={onOpen}>{t("Ver guia")}</button>}
          <button className="secondary" onClick={onHide}>{t("Ocultar guia")}</button>
        </div>
      </div>
      {expanded && <ol className="first-steps-list">
        {steps.map(([target, title, detail, action]) => (
          <li key={target}>
            <h3>{t(title)}</h3>
            <p>{t(detail)}</p>
            <button className="secondary" onClick={() => onStep(target)}>{t(action)}</button>
          </li>
        ))}
      </ol>}
    </section>
  );
}
