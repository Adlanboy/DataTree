import { useLanguage } from "./Locale.jsx";
import React, { useState } from "react";
import { api } from "./api.js";

export default function FileVersions({ file, files, fmtSize, run }) {
  const { t, locale } = useLanguage();
  const [versions, setVersions] = useState(null);
  const [sourceId, setSourceId] = useState(file.id);
  const path = "/library/" + encodeURIComponent(file.id) + "/versions";
  const candidates = files.filter(row => row.type === file.type);
  const source = candidates.find(row => row.id === sourceId);
  const refresh = async () => setVersions(await api(path));
  const save = () => run(async () => {
    const rows = await api(path,{ method:"POST", body:JSON.stringify({sourceId}) });
    setVersions(rows);
  }, t("Versão privada guardada."));
  return <>
    <button className="secondary" type="button" aria-expanded={versions !== null}
      onClick={() => versions ? setVersions(null) : run(refresh)}>
      {t("Histórico de versões")}
    </button>
    {versions && <div>
      <p>{t("Guarde uma cópia do conteúdo atual ou associe outro arquivo da biblioteca com o mesmo formato. Cada versão ocupa espaço e só você pode acessá-la.")}</p>
      <label>{t("Conteúdo da versão")}
        <select value={sourceId} onChange={e => setSourceId(e.target.value)}>
          {candidates.map(row => <option key={row.id} value={row.id}>
            {row.id === file.id ? t("Atual") + " · " : ""}{row.folder ? row.folder + "/" : ""}{row.name} · {fmtSize(row.size)} · {new Date(row.createdAt).toLocaleString(locale)}
          </option>)}
        </select>
      </label>
      <button className="secondary" type="button" disabled={!source || versions.length >= 20}
        onClick={save}>{t("Guardar versão")} ({versions.length}/20)</button>
      <p>{t("Restaurar cria um novo arquivo privado na raiz da biblioteca e preserva o original.")}</p>
      {!versions.length && <small>{t("Sem versões guardadas.")}</small>}
      {versions.map(row => {
        const url = path + "/" + encodeURIComponent(row.id);
        const title = row.name + " · " + new Date(row.at).toLocaleString(locale);
        return <div key={row.id} className="library-row">
          <span>{title} · {fmtSize(row.size)}</span>
          <button className="secondary" type="button" aria-label={t("Restaurar versão de") + " " + title}
            onClick={() => run(() => api(url + "/restore", {method:"POST"}), t("Cópia privada restaurada."))}>{t("Restaurar versão")}</button>
          <button className="secondary" type="button" aria-label={t("Apagar versão de") + " " + title} onClick={() => {
            if (window.confirm(t("Apagar definitivamente a versão de") + " " + title + "?")) run(async () => {
              await api(url, {method:"DELETE"});
              setVersions(rows => rows.filter(entry => entry.id !== row.id));
            }, t("Versão apagada."));
          }}>{t("Apagar versão")}</button>
        </div>;
      })}
    </div>}
  </>;
}
