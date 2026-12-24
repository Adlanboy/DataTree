import {StatusLabel,useLanguage} from "./Locale.jsx";
import React,{useEffect,useState} from "react";
import { api } from "./api.js";
import { Sparkles } from "lucide-react";
import "./assistant.css";

const path="/assistant";
const scopes={
  network:"Somente sua solicitação vai ao provedor. O DataTree usa as profissões e competências sugeridas para buscar perfis públicos localmente.",
  find:"Nomes, pastas e etiquetas de até 80 arquivos recentes. Esta busca não fica no histórico.",
  organize:"Nomes, pastas e etiquetas de até 80 arquivos e nomes de até 40 pastas de destino. Pastas compartilhadas ficam de fora. Você revisa e escolhe o que mover.",
  document:"Até 12 mil caracteres do arquivo de texto ou documento indexado escolhido.",
  transcribe:"Todo o áudio selecionado na sua biblioteca, até 8 MB.",
  feed:"O provedor recebe apenas sua solicitação para sugerir termos relacionados. O DataTree busca as publicações localmente e não salva os resultados no histórico do assistente.",
  posts:"Até 400 caracteres de cada um dos seus 30 posts recentes, inclusive os privados. Esta busca não fica no histórico."
};

function ReviewMoves({plan,busy,apply,cancel}) {
  const {t,locale}=useLanguage();
  const [selected,setSelected]=useState([]);
  if (!plan.moves.length) return <p>{t("Nenhuma mudança sugerida para estas pastas.")}</p>;
  return <fieldset disabled={busy} className="root-moves">
    <legend>{t("Revise as sugestões")}</legend>
    <p>{t("Marque os arquivos que deseja mover. A proposta vale por 10 minutos e só pode ser aplicada uma vez.")}</p>
    {plan.moves.map(({name,bytes,from,to},i)=><label className="check" key={i}>
      <input type="checkbox" checked={selected.includes(i)}
        onChange={e=>setSelected(e.target.checked?[...selected,i]:selected.filter(n=>n!==i))}/>
      <span><strong>{name}</strong> · {bytes.toLocaleString(locale)} bytes<br/>
        {t("De")} <bdi>{from||t("Sem pasta")}</bdi> {t("para")} <bdi>{to}</bdi></span>
    </label>)}
    <button type="button" disabled={!selected.length} className="primary"
      onClick={()=>apply({planId:plan.planId,selected,confirm:true})}>{t("Confirmar movimentação")} ({selected.length})</button>
    <button type="button" className="secondary" onClick={cancel}>{t("Descartar proposta")}</button>
  </fieldset>;
}

export default function Assistant({contactId,onOpenProfile}) {
  const [config,setConfig]=useState(null),[error,setError]=useState("");
  const {t,locale}=useLanguage();
  const [operation,setOperation]=useState(contactId?"conversation":"ask");
  const [contact,setContact]=useState(contactId||""), [fileId,setFile]=useState("");
  const [question,setQuestion]=useState(""), [accepted,setAccepted]=useState(false);
  const [result,setResult]=useState(null), [busy,setBusy]=useState(false), [save,setSave]=useState(false);
  const dialog=["conversation","reply"].includes(operation) || (operation==="translate"&&!!contact);
  const upload=["document","transcribe"].includes(operation);
  const other=config?.contacts?.find(row=>row.id===contact);
  const refresh=async()=>{
    const data=await api(path);
    setConfig(data);
    if (!data.tasks.some(item=>item.key===operation)) setOperation("ask");
  };
  useEffect(()=>{refresh().catch(e=>setError(e.status ? e.message : <StatusLabel label="IA indisponível"/>));},[]);
  useEffect(()=>{setAccepted(false);setResult(null);setSave(false);},[operation,contact,fileId]);
  const canSave=!upload&&!dialog&&!["image","organize","feed","find","posts","moderation"].includes(operation);
  async function run(action,{update=true,proposal=false}={}) {
    if (busy) return;
    setError("");setBusy(true);setAccepted(false);
    try {
      await action();
      if (update) await refresh();
    } catch(e) {
      setError(e.status ? e.message : !update ? <StatusLabel label="IA indisponível"/> : proposal
        ? <StatusLabel label="Conexão interrompida. Confira as pastas na biblioteca antes de tentar de novo."/>
        : <StatusLabel label="Conexão interrompida. Confira o histórico e a cota antes de reenviar."/>);
      if (e.status===403||e.status===429) await refresh().catch(()=>{});
    }
    finally {setBusy(false);}
  }
  function applyProposal(body) {
    run(async()=>{
      try {
        const {moved}=await api(path+"/organize",{method:"POST",body:JSON.stringify(body)});
        setResult({moved});
      } catch(e) {
        if (e.status===409||!e.status) setResult(null);
        throw e;
      }
    },{proposal:true});
  }
  function submit(event) {
    event.preventDefault();
    if (!accepted || busy) return;
    const body={operation,contactId:dialog?contact:null,fileId:upload?fileId:null,
      question,consent:accepted,provider:config.origin,save:canSave&&save};
    run(async()=>{setResult(null);setResult(await api(path,{method:"POST",body:JSON.stringify(body)}));});
  }
  return <section className="root-ai">
    <div className="page-title"><div><span className="eyebrow">{t("ASSISTENTE")}</span><h1>ROOT AI</h1></div><Sparkles size={28}/></div>
    {error && <p role="alert" className="error">{error}</p>}
    {!config && !error && <p role="status">{t("Consultando disponibilidade…")}</p>}
    {config && !config.enabled && <div className="card"><h2>{t("IA indisponível")}</h2><p>{t("Este servidor ainda não tem um provedor configurado. Seus arquivos e conversas continuam no DataTree.")}</p></div>}
    {config?.enabled && <form className="card root-form" onSubmit={submit}>
      <div><b>{config.model}</b><p>{config.used} / {config.daily} {t("solicitações nas últimas 24 horas")}</p></div>
      <fieldset disabled={busy}>
        <label>{t("Como posso ajudar?")}
          <select value={operation} onChange={e=>{setOperation(e.target.value);setQuestion("");setContact("");setFile("");}}>
            {config.tasks.map(item=><option key={item.key} value={item.key}>{t(item.label)}</option>)}
          </select>
        </label>
        {upload && <label>{t("Arquivo da biblioteca")}<select required value={fileId} onChange={e=>{setFile(e.target.value);setQuestion("");}}>
          <option value="">{t("Escolher arquivo")}</option>
          {config.files.filter(f=>operation==="transcribe"?f.type.startsWith("audio/"):!(/^(audio|image|video)\//.test(f.type))).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
        </select></label>}
        {(dialog||operation==="translate") && <>
          <label>{t("Conversa")}<select value={contact} onChange={e=>{setContact(e.target.value);setQuestion("");}}>
            <option value="">{operation==="translate"?t("Somente o texto abaixo"):t("Escolher conversa")}</option>
            {config.contacts.map(row=><option key={row.id} value={row.id}>@{row.username}</option>)}
          </select></label>
          {dialog && <div>
            <p>{t("Com permissão de ambos, cada participante poderá enviar a")} {config.origin} {t("os últimos 20 textos desta conversa por uma hora. Não inclui anexos nem mensagens temporárias, criptografadas ou ocultas.")}</p>
            {other && <><button className="secondary" type="button" onClick={()=>run(()=>api(path+"/contacts/"+contact,{method:"PUT",body:JSON.stringify({provider:config.origin,allow:!other.allowed})}))}>
              {other.allowed?t("Revogar permissão"):t("Autorizar conversa por uma hora")}</button>
              {!other.approved && <p>{t("Falta autorização do contato.")}</p>}</>}
          </div>}
        </>}
        {scopes[operation] && <p>{t(scopes[operation])}</p>}
        <label>{operation==="translate"?t("Texto ou idioma de destino"):t("Sua solicitação")}
          <textarea rows={5} maxLength={3000} value={question} onChange={e=>{setQuestion(e.target.value);setAccepted(false);if(result?.moves||result?.posts||result?.image)setResult(null);}} placeholder={t("Escreva aqui. Evite senhas e dados de terceiros.")}/>
        </label>
        {canSave && <label className="check"><input type="checkbox" checked={save} onChange={e=>{setSave(e.target.checked);setAccepted(false);}}/>{t("Guardar resposta por até 30 dias nesta conta")}</label>}
        <label className="check"><input type="checkbox" required checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>{t("Autorizo enviar a solicitação e os dados selecionados a")} {config.origin}.</label>
        <button className="primary" disabled={!accepted||config.used>=config.daily||(dialog&&(!other?.allowed||!other?.approved))}>{busy?t("Aguardando…"):t("Enviar ao ROOT AI")}</button>
      </fieldset>
    </form>}
    <div aria-live="polite">{result && <article className="card">
      {result.moves ? <ReviewMoves plan={result} busy={busy} apply={applyProposal} cancel={()=>setResult(null)}/>
        : result.moved ? <p role="status">{t("Arquivos movidos na biblioteca")} · {result.moved}</p>
        : result.posts ? <>
          <h2>{t("Publicações do feed")}</h2>
          <p>{t("Termos relacionados")} · {result.concepts.join(", ")}</p>
          {!result.posts.length && <p>{t("Nenhuma publicação visível corresponde a esses termos. Tente outra descrição.")}</p>}
          {result.posts.map(post=><a key={post.id} className="secondary root-person"
            href={"/?post="+encodeURIComponent(post.id)} target="_blank" rel="noopener noreferrer">
            <strong>@{post.username} · {t("Abrir publicação em nova aba")}</strong>
            <span>{post.excerpt}</span>
          </a>)}
        </>
        : <><h2>{t("Resposta")}</h2><p>{t("Confira as informações antes de usá-las.")}</p></>}
      {result.template && <p>{t("Modelo de atendimento selecionado pela IA. Revise antes de enviar.")}</p>}
      {result.answer && <div className="root-result">{result.answer}</div>}
      {result.ageRequired && <p>{t("A sugestão de perfis só está disponível para adultos. Confira a faixa etária em Privacidade e perfil.")}</p>}
      {result.people && <>
        <h3>{t("Conexões no DataTree")}</h3>
        {!result.people.length && <p>{t("Nenhum perfil público compatível na busca atual.")}</p>}
        {result.people.map(person=><button key={person.id} className="secondary root-person" type="button" onClick={()=>onOpenProfile(person)}>
          <strong>{person.name} · @{person.username}</strong><span>{person.role} · {person.common.join(", ")}</span>
        </button>)}
      </>}
      {result.image && <><img src={result.image} alt={t("Imagem gerada pelo assistente")}/><a className="link" download="datatree.png" href={result.image}>{t("Baixar imagem")}</a></>}
    </article>}</div>
    <button className="secondary" disabled={busy} onClick={()=>run(refresh,{update:false})}>{t("Atualizar disponibilidade")}</button>
    {!!config?.history?.length && <section className="card"><h2>{t("Respostas salvas")}</h2>
      {config.history.map(row=><details key={row.rowid}><summary>{new Date(row.at).toLocaleString(locale)} · {row.provider}</summary><p className="root-result">{row.answer||t("Chave indisponível")}</p></details>)}
      <button className="secondary" disabled={busy} onClick={()=>run(async()=>{
        await api(path+"/history",{method:"DELETE"});
        setConfig(current=>({...current,history:[]}));
      })}>{t("Apagar respostas salvas")}</button></section>}
  </section>;
}
