import React,{useEffect,useRef,useState} from "react";
import {api,downloadFile} from "./api.js";
import {useLanguage} from "./Locale.jsx";

export default function ApiReference() {
  const {t}=useLanguage();
  const [items,setItems]=useState(null);
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function load(download=false){
    active.current?.abort();
    const controller=new AbortController();
    const {signal}=controller;
    active.current=controller;
    setError("");
    setSaving(download);
    try {
      const options={signal,cache:"no-store"};
      if(download) return await downloadFile({downloadUrl:"/api/openapi.json",name:"datatree-openapi.json"},options);
      const doc=await api("/openapi.json",options);
      if(!signal.aborted) setItems(Object.values(doc.paths).flatMap(route=>Object.values(route)));
    }catch(e){
      if(!signal.aborted) setError(e.message);
    }finally{
      if(!signal.aborted) setSaving(false);
    }
  }
  const terms=query.trim().toLowerCase().split(/\s+/);
  const results=items?.filter(item=>terms.every(term=>item.summary.toLowerCase().includes(term)));
  return <details onToggle={event=>{
    if(event.target!==event.currentTarget) return;
    if(event.currentTarget.open) load();
    else {active.current?.abort();setItems(null);setError("");setQuery("");setSaving(false);}
  }}>
    <summary>{t("Referência da API")}</summary>
    {error && <p role="alert">{error}</p>}
    {!items && (error?<button type="button" className="secondary" onClick={()=>load()}>{t("Tentar novamente")}</button>
      :<p role="status">{t("Consultando servidor…")}</p>)}
    {items && <>
      <label>{t("Buscar método ou rota")}<input type="search" value={query} maxLength={150}
        onChange={e=>setQuery(e.target.value)} placeholder="GET /api/files"/></label>
      <p role="status">{t("Operações exibidas")} · {Math.min(12,results.length)} / {results.length}</p>
      {results.slice(0,12).map(row=><details key={row.operationId||row.summary}>
        <summary style={{overflowWrap:"anywhere"}}>{row.summary}</summary>
        <pre dir="ltr" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:"18rem",overflow:"auto"}} tabIndex={0}>{JSON.stringify(row,null,2)}</pre>
      </details>)}
      <button className="secondary" type="button" disabled={saving} onClick={()=>load(true)}>
        {saving?t("Baixando…"):t("Baixar OpenAPI completo")}
      </button>
    </>}
  </details>;
}
