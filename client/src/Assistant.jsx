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
  const [selected,setSelected]=useState([]);
  if (!plan.moves.length) return <p>Nenhuma mudança sugerida para estas pastas.</p>;
  return <fieldset disabled={busy} className="root-moves">
    <legend>Revise as sugestões</legend>
    <p>Marque os arquivos que deseja mover. A proposta vale por 10 minutos e só pode ser aplicada uma vez.</p>
    {plan.moves.map(({name,bytes,from,to},i)=><label className="check" key={i}>
      <input type="checkbox" checked={selected.includes(i)}
        onChange={e=>setSelected(e.target.checked?[...selected,i]:selected.filter(n=>n!==i))}/>
      <span><strong>{name}</strong> · {bytes.toLocaleString("pt-BR")} bytes<br/>
        De <bdi>{from||"Sem pasta"}</bdi> para <bdi>{to}</bdi></span>
    </label>)}
    <button type="button" disabled={!selected.length} className="primary"
      onClick={()=>apply({planId:plan.planId,selected,confirm:true})}>Confirmar movimentação ({selected.length})</button>
    <button type="button" className="secondary" onClick={cancel}>Descartar proposta</button>
  </fieldset>;
}

export default function Assistant({contactId,onOpenProfile}) {
  const [config,setConfig]=useState(null),[error,setError]=useState("");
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
  useEffect(()=>{refresh().catch(e=>setError(e.message));},[]);
  useEffect(()=>{setAccepted(false);setResult(null);setSave(false);},[operation,contact,fileId]);
  const canSave=!upload&&!dialog&&!["image","organize","feed","find","posts","moderation"].includes(operation);
  async function run(action,update=true) {
    if (busy) return;
    setError("");setBusy(true);setAccepted(false);
    try {
      await action();
      if (update) await refresh();
    } catch(e) {
      setError(e.status?e.message:"Conexão interrompida. Confira o histórico e a cota antes de reenviar.");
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
        if (!e.status) throw Object.assign(new Error("Conexão interrompida. Confira as pastas na biblioteca antes de tentar de novo."),{status:503});
        throw e;
      }
    });
  }
  function submit(event) {
    event.preventDefault();
    if (!accepted || busy) return;
    const body={operation,contactId:dialog?contact:null,fileId:upload?fileId:null,
      question,consent:accepted,provider:config.origin,save:canSave&&save};
    run(async()=>{setResult(null);setResult(await api(path,{method:"POST",body:JSON.stringify(body)}));});
  }
  return <section className="root-ai">
    <div className="page-title"><div><span className="eyebrow">ASSISTENTE</span><h1>ROOT AI</h1></div><Sparkles size={28}/></div>
    {error && <p role="alert" className="error">{error}</p>}
    {!config && !error && <p role="status">Consultando disponibilidade…</p>}
    {config && !config.enabled && <div className="card"><h2>IA indisponível</h2><p>Este servidor ainda não tem um provedor configurado. Seus arquivos e conversas continuam no DataTree.</p></div>}
    {config?.enabled && <form className="card root-form" onSubmit={submit}>
      <div><b>{config.model}</b><p>{config.used} de {config.daily} solicitações nas últimas 24 horas</p></div>
      <fieldset disabled={busy}>
        <label>Como posso ajudar?
          <select value={operation} onChange={e=>{setOperation(e.target.value);setQuestion("");setContact("");setFile("");}}>
            {config.tasks.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
        {upload && <label>Arquivo da biblioteca<select required value={fileId} onChange={e=>{setFile(e.target.value);setQuestion("");}}>
          <option value="">Escolher arquivo</option>
          {config.files.filter(f=>operation==="transcribe"?f.type.startsWith("audio/"):!(/^(audio|image|video)\//.test(f.type))).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
        </select></label>}
        {(dialog||operation==="translate") && <>
          <label>Conversa<select value={contact} onChange={e=>{setContact(e.target.value);setQuestion("");}}>
            <option value="">{operation==="translate"?"Somente o texto abaixo":"Escolher conversa"}</option>
            {config.contacts.map(row=><option key={row.id} value={row.id}>@{row.username}</option>)}
          </select></label>
          {dialog && <div>
            <p>Com permissão de ambos, cada participante poderá enviar a {config.origin} os últimos 20 textos desta conversa por uma hora. Não inclui anexos nem mensagens temporárias, criptografadas ou ocultas.</p>
            {other && <><button className="secondary" type="button" onClick={()=>run(()=>api(path+"/contacts/"+contact,{method:"PUT",body:JSON.stringify({provider:config.origin,allow:!other.allowed})}))}>
              {other.allowed?"Revogar permissão":"Autorizar conversa por uma hora"}</button>
              {!other.approved && <p>Falta autorização do contato.</p>}</>}
          </div>}
        </>}
        {scopes[operation] && <p>{scopes[operation]}</p>}
        <label>{operation==="translate"?"Texto ou idioma de destino":"Sua solicitação"}
          <textarea rows={5} maxLength={3000} value={question} onChange={e=>{setQuestion(e.target.value);setAccepted(false);if(result?.moves||result?.posts)setResult(null);}} placeholder="Escreva aqui. Evite senhas e dados de terceiros."/>
        </label>
        {canSave && <label className="check"><input type="checkbox" checked={save} onChange={e=>{setSave(e.target.checked);setAccepted(false);}}/>Guardar resposta por até 30 dias nesta conta</label>}
        <label className="check"><input type="checkbox" required checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>Autorizo enviar a solicitação e os dados selecionados a {config.origin}.</label>
        <button className="primary" disabled={!accepted||config.used>=config.daily||(dialog&&(!other?.allowed||!other?.approved))}>{busy?"Aguardando…":"Enviar ao ROOT AI"}</button>
      </fieldset>
    </form>}
    <div aria-live="polite">{result && <article className="card">
      {result.moves ? <ReviewMoves plan={result} busy={busy} apply={applyProposal} cancel={()=>setResult(null)}/>
        : result.moved ? <p role="status">Arquivos movidos na biblioteca · {result.moved}</p>
        : result.posts ? <>
          <h2>Publicações do feed</h2>
          <p>Termos relacionados · {result.concepts.join(", ")}</p>
          {!result.posts.length && <p>Nenhuma publicação visível corresponde a esses termos. Tente outra descrição.</p>}
          {result.posts.map(post=><a key={post.id} className="secondary root-person"
            href={"/?post="+encodeURIComponent(post.id)} target="_blank" rel="noopener noreferrer">
            <strong>@{post.username} · Abrir publicação em nova aba</strong>
            <span>{post.excerpt}</span>
          </a>)}
        </>
        : <><h2>Resposta</h2><p>Confira as informações antes de usá-las.</p></>}
      {result.template && <p>Modelo de atendimento selecionado pela IA. Revise antes de enviar.</p>}
      {result.answer && <div className="root-result">{result.answer}</div>}
      {result.ageRequired && <p>A sugestão de perfis só está disponível para adultos. Confira a faixa etária em Privacidade e perfil.</p>}
      {result.people && <>
        <h3>Conexões no DataTree</h3>
        {!result.people.length && <p>Nenhum perfil público compatível na busca atual.</p>}
        {result.people.map(person=><button key={person.id} className="secondary root-person" type="button" onClick={()=>onOpenProfile(person)}>
          <strong>{person.name} · @{person.username}</strong><span>{person.role} · {person.common.join(", ")}</span>
        </button>)}
      </>}
      {result.image && <><img src={result.image} alt="Imagem gerada pelo assistente"/><a className="link" download="datatree.png" href={result.image}>Baixar imagem</a></>}
    </article>}</div>
    <button className="secondary" disabled={busy} onClick={()=>run(refresh,false)}>Atualizar disponibilidade</button>
    {!!config?.history?.length && <section className="card"><h2>Respostas salvas</h2>
      {config.history.map(row=><details key={row.rowid}><summary>{new Date(row.at).toLocaleString("pt-BR")} · {row.provider}</summary><p className="root-result">{row.answer||"Chave indisponível"}</p></details>)}
      <button className="secondary" disabled={busy} onClick={()=>run(async()=>{
        await api(path+"/history",{method:"DELETE"});
        setConfig(current=>({...current,history:[]}));
      })}>Apagar respostas salvas</button></section>}
  </section>;
}
