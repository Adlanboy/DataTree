import { useLanguage } from "./Locale.jsx";
import React,{ useState } from "react";
import { api } from "./api.js";

export function SuggestText({file,run}) {
  const { t } = useLanguage();
  const route="/library/received/"+encodeURIComponent(file.id)+"/text";
  const [state,setState]=useState(null);
  const [draft,setDraft]=useState("");
  const open=()=>run(async()=>{
    const data=await api(route);
    setState(data);
    setDraft(data.text);
  });
  const close=()=>{setState(null);setDraft("");};
  if (!state) return <button className="secondary" type="button" onClick={open}>{t("Sugerir edição de TXT")}</button>;
  return <div>
    {state.pending ? <>
      <p>{t("Proposta enviada. Até a decisão, a cópia usa espaço da sua conta.")}</p>
      <button className="secondary" type="button" onClick={()=>run(async()=>{
        await api(route+"/"+state.pending,{method:"DELETE"});
        close();
      },t("Proposta retirada."))}>{t("Retirar proposta")}</button>
    </> : <>
      <label>{t("Editar")} {file.name}
        <textarea rows={8} maxLength={65536} value={draft} onChange={e=>setDraft(e.target.value)} />
      </label>
      <small>{t("Até 64 KiB em UTF-8. O titular poderá guardar sua proposta como versão privada. O original permanece compartilhado sem alterações.")}</small>
      <button className="secondary" type="button" disabled={!draft || draft===state.text}
        onClick={()=>run(async()=>{
          const {id}=await api(route,{method:"POST",body:JSON.stringify({base:state.base,text:draft})});
          setState({pending:id});setDraft("");
        },t("Proposta enviada ao titular."))}>{t("Enviar proposta")}</button>
    </>}
    <button className="secondary" type="button" onClick={close}>{t("Fechar edição")}</button>
  </div>;
}

export function ReviewText({row,run,onAccepted}) {
  const { t } = useLanguage();
  const path="/library/"+encodeURIComponent(row.fileId)+"/edits/"+encodeURIComponent(row.id);
  const [review,setReview]=useState(null);
  return <div>
    <strong>{row.name} · @{row.username}</strong>
    {review ? <>
      <label>{t("Original")}<textarea readOnly rows={5} value={review.original}/></label>
      <label>{t("Proposta")}<textarea readOnly rows={5} value={review.suggestion}/></label>
      <small>{t("O conteúdo aceito ocupará espaço no seu histórico privado de versões. Para criar um arquivo separado, restaure a versão pelo histórico.")}</small>
      <button type="button" className="secondary" onClick={()=>run(async()=>{
        await api(path+"/accept",{method:"POST"});
        onAccepted(row.fileId);
      },t("Proposta guardada no histórico de versões."))}>{t("Aceitar como versão privada")}</button>
      <button type="button" className="secondary" onClick={()=>setReview(null)}>{t("Fechar comparação")}</button>
    </> : <button type="button" className="secondary" onClick={()=>run(async()=>setReview(await api(path)))}>{t("Comparar textos")}</button>}
    <button type="button" className="secondary" onClick={()=>run(()=>api(path,{method:"DELETE"}),t("Proposta recusada."))}>{t("Recusar proposta")}</button>
  </div>;
}
