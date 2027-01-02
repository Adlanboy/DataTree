import React,{useEffect,useRef,useState} from "react";
import {api} from "./api.js";
import {useLanguage} from "./Locale.jsx";

export default function Operations() {
  const {t,locale}=useLanguage();
  const [stats,setStats]=useState(null), [error,setError]=useState("");
  const request=useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function refresh() {
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setError("");
    setStats(null);
    try {
      const data=await api("/operations",{signal:controller.signal,cache:"no-store"});
      if (!controller.signal.aborted) setStats(data);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    }
  }
  return <details onToggle={event=>{
    if (event.currentTarget.open) refresh();
    else { request.current?.abort(); setStats(null); setError(""); }
  }}>
    <summary>{t("Operação do servidor")}</summary>
    {error ? <p role="alert">{error}</p> : !stats ? <p role="status">{t("Consultando servidor…")}</p> :
      <>
        <p>{t("Desde o início do processo")} · {Math.floor(stats.uptimeSeconds/60)} min</p>
        <dl className="operation-metrics">
          {[
            ["Requisições encerradas",stats.requests],["Em andamento",stats.pending],
            ["Erros do servidor",stats.serverErrors],["Conexões interrompidas",stats.interrupted],
            ["Limite de requisições",stats.limited],["Memória residente",Math.round(stats.rssBytes/1048576)+" MiB"],
            ["Atraso do loop (p99)",stats.loopP99ms+" ms"],
            ...[["ROOT AI","assistant"],["Chamadas","calls"],["Cadastro","signup"]]
              .map(([label,key])=>[label,t(stats.flags[key]?"Ativado":"Desativado")])
          ].map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd>{value??"—"}</dd></div>)}
        </dl>
        <h4>{t("Falhas recentes")}</h4>
        {!stats.recent?.length && <p>{t("Nenhuma falha registrada.")}</p>}
        {stats.recent?.map(row=><div key={row.id} className="session-item">
          <strong>{row.status??t("Interrompida")} · {row.method} {row.route}</strong>
          <small>{new Date(row.at).toLocaleString(locale)} · {row.ms} ms</small>
          <code>{row.id}</code>
        </div>)}
      </>}
    <button className="secondary" type="button" onClick={refresh}>{t("Atualizar métricas")}</button>
  </details>;
}
