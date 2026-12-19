import { useSpaceLanguage } from "./space-english.js";
import React from "react";

function Extension({ item, owner, path, busy, run }) {
  const { t } = useSpaceLanguage();
  const endpoint = path + "/extensions/" + encodeURIComponent(item.id);
  function activate(event) {
    event.preventDefault();
    const permissions = item.permissions.map(({ key }) => key);
    run(endpoint, "PUT", { revision: item.revision, permissions });
  }
  return <section className="sp-stack" aria-label={t(item.name)}>
    <h3>{t(item.name)} <small>v{item.version}</small></h3>
    {item.active ? <>
      <dl className="sp-numbers">
        {item.values.map(({ key, label, value }) => <div key={key}><dt>{t(label)}</dt><dd>{value}</dd></div>)}
      </dl>
      <small>{t("Permissões de leitura ·")} {item.permissions.map((permission) => t(permission.label)).join(", ")}</small>
      {owner && <button className="secondary" disabled={busy} onClick={() => run(endpoint, "DELETE")}>
        {t("Desativar")} {t(item.name)}
      </button>}
    </> : owner && <form onSubmit={activate}>
      <fieldset className="sp-stack" disabled={busy}>
        <legend>{t("Autorizar leitura para este painel")}</legend>
        {item.permissions.map(({ key, label }) =>
          <label key={key} className="sp-check"><input required type="checkbox" /> {t(label)}</label>)}
        <button className="secondary">{t("Ativar")} {t(item.name)}</button>
      </fieldset>
    </form>}
  </section>;
}

export default function SpaceExtensions({ detail, busy, run }) {
  const { t } = useSpaceLanguage();
  const items = detail.extensions?.filter((item) => detail.mine || item.active);
  if (!detail.member || !items?.length) return null;
  const count = items.filter((item) => item.active).length;
  return <details>
    <summary>{t("Extensões do espaço ·")} {count} {t(count === 1 ? "ativa" : "ativas")}</summary>
    <div className="sp-stack">
      <p>{t("Os painéis usam apenas as atividades visíveis na página e no filtro atual de cada participante. Os dados ficam no DataTree.")}</p>
      {items.map((item) => <Extension key={item.revision + item.active} path={"/" + detail.id}
        owner={detail.mine} item={item} run={run} busy={busy} />)}
    </div>
  </details>;
}
