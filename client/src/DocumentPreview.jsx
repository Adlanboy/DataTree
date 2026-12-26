import { useMediaLanguage } from "./media-english.js";
import React, { useEffect, useState } from "react";
import { request } from "./api.js";

export const supportsOffice = file =>
  /^application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet)$/.test(file.type);

function Block({ block, title }) {
  const { t } = useMediaLanguage();
  if (block.kind === "heading") return <h3>{block.text}</h3>;
  if (block.kind !== "table") return <p>{block.text}</p>;
  return <div className="document-grid" tabIndex={0} role="region" aria-label={t("Tabela de ") + title}>
    <table aria-label={title}>
      {block.columns && <thead><tr>{block.columns.map(column =>
        <th key={column} scope="col">{column}</th>)}</tr></thead>}
      <tbody>{block.rows.map((row,i) => <tr key={i}>{row.map((cell,j) =>
        block.columns && j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export default function DocumentPreview({file,Modal,onClose}) {
  const { t } = useMediaLanguage();
  const pdf = file.type === "application/pdf";
  const [page,setPage] = useState(1);
  const [asText,setText] = useState(false);
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [retry,setRetry] = useState(0);
  const path = "/api/library/" + encodeURIComponent(file.id) +
    (pdf ? "/page/" + page + (asText ? "?text=1" : "") : "/document");
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    let url;
    setError(""); setData(null);
    async function load() {
      const response = await request(path,{signal,cache:"no-store"});
      const count = Number(response.headers.get("X-Page-Count"));
      if (pdf && !asText) {
        const blob = await response.blob();
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        setData({url,count});
      } else {
        const result = await response.json();
        if (!signal.aborted) setData({...result,count});
      }
    }
    load().catch(e => { if (!signal.aborted) setError(e.message); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  },[path,pdf,asText,retry]);
  const section = data?.sections?.[page-1];
  const count = pdf ? data?.count : data?.sections?.length;
  return <Modal title={pdf ? t("Prévia do PDF") : t("Prévia do documento")} className="library-pdf" onClose={onClose}>
    <strong>{file.name}</strong>
    <div className="library-row">
      <button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page-1)}>{t("Anterior")}</button>
      <span aria-live="polite">{pdf ? t("Página") : t("Seção")} {page}{count ? t(" de ") + count : ""}</span>
      <button type="button" className="secondary" disabled={!data || page >= (count || 1000) || (pdf && page >= 1000)}
        onClick={() => setPage(page+1)}>{t("Próxima")}</button>
      {pdf && <button type="button" className="secondary" aria-pressed={asText} onClick={() => setText(!asText)}>{t("Modo texto")}</button>}
    </div>
    {error ? <div role="alert"><p>{error}</p><button className="secondary" type="button"
      onClick={() => setRetry(retry+1)}>{t("Tentar novamente")}</button></div> : !data ? <p role="status">{t("Carregando…")}</p> :
      pdf ? data.url ? <img src={data.url} alt={file.name + " · " + page} /> :
        <p className="document-text">{data.text || t("Página sem texto selecionável.")}</p> :
      <article className="document-text" key={page}>
        <small>{t("Prévia de texto e tabelas. Imagens e estilos podem ser omitidos. Fórmulas usam valores salvos.")}</small>
        <h2>{section.title}</h2>
        {!section.blocks.length && <p>{t("Nenhum texto encontrado nesta seção.")}</p>}
        {section.blocks.map((block,i) => <Block key={i} block={block} title={section.title} />)}
      </article>}
    {pdf && count > 1000 && <small>{t("Prévia limitada às primeiras 1.000 páginas.")}</small>}
  </Modal>;
}
