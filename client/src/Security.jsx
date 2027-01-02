import ApiReference from "./ApiReference.jsx";
import Operations from "./Operations.jsx";
import { StatusLabel, useLanguage } from "./Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "./api.js";

const send = (url,body,method="POST") => api(url,{method,body:JSON.stringify(body)});

// Audit actions come from the server's closed list. Device descriptions,
// appeal decisions and unknown actions must stay exactly as received.
const eventNames = {
  "Novo acesso":"New sign-in",
  "Sessão encerrada":"Session ended",
  "Segundo fator ativado":"Two-factor authentication enabled",
  "Segundo fator desativado":"Two-factor authentication disabled",
  "Email confirmado":"Email verified",
  "Senha recuperada":"Password reset",
  "Google vinculado":"Google account linked",
  "Google removido":"Google account unlinked",
  "Chave de acesso criada":"Passkey created",
  "Chave de acesso removida":"Passkey removed",
};

function Google({clientId,onCredential}) {
  const { t, locale } = useLanguage();
  const ref=useRef(null), callback=useRef(onCredential);
  callback.current=onCredential;
  const [active,setActive]=useState(false);
  const [failed,setFailed]=useState(false);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    if (!active) return;
    const script=document.createElement("script");
    script.src="https://accounts.google.com/gsi/client";
    script.onload=()=>{
      if (!ref.current) return;
      const id=window.google.accounts.id;
      id.initialize({client_id:clientId,callback:({credential})=>callback.current(credential)});
      setReady(true);
    };
    script.onerror=()=>setFailed(true);
    document.head.appendChild(script);
    return ()=>script.remove();
  },[active,clientId]);
  useEffect(()=>{
    if (!ready || !ref.current) return;
    const container=ref.current;
    window.google.accounts.id.renderButton(container,{theme:"outline",locale:locale==="en" ? "en" : "pt_BR"});
    return ()=>container.replaceChildren();
  },[ready,locale]);
  return active ? <div ref={ref}>{failed && t("Não foi possível acessar o Google.")}</div> : <button type="button" className="secondary" onClick={()=>setActive(true)}>{t("Carregar login Google")}</button>;
}

function AppealStatus({appeal}) {
  const { t, locale } = useLanguage();
  return <div role="status">
    {!appeal ? t("Nenhum recurso encontrado.") : <>
      <strong>{t("Último recurso")} · {new Date(appeal.createdAt).toLocaleString(locale)}</strong>
      <p>{appeal.reviewedAt ? (appeal.decision || t("Análise concluída.")) : t("Aguardando análise da equipe.")}</p>
    </>}
  </div>;
}

export function LoginHelp({form,otp,setOtp,onLogin,penalty}) {
  const { t } = useLanguage();
  const [options,setOptions]=useState(null);
  const [code,setCode]=useState(""), [password,setPassword]=useState(""), [appeal,setAppeal]=useState("");
  const [result,setResult]=useState(null);
  const generation=useRef(0);
  useEffect(()=>{
    generation.current++;
    setResult(null);
    setAppeal("");
  },[form.email,form.password,penalty]);
  const [busy,setBusy]=useState(false), [notice,setNotice]=useState("");
  async function run(action) {
    setNotice(""); setBusy(true);
    try {
      const data=await action();
      if (data?.token) { localStorage.setItem("datatree_token",data.token); onLogin(data.user); }
      else if (React.isValidElement(data)) setNotice(data);
    } catch(e) { setNotice(e.message); } finally { setBusy(false); }
  }
  return <details className="security-panel" open={penalty || undefined} onToggle={e=>{
    if (!e.currentTarget.open) { generation.current++; setResult(null); }
    if (e.currentTarget.open && !options) run(async()=>setOptions(await api("/auth/methods")));
  }}>
    <summary>{t("Outras formas de acesso e ajuda")}</summary>
    <fieldset disabled={busy}>
      <label>{t("Segundo fator, se ativo")}<input value={otp} autoComplete="one-time-code" inputMode="numeric" maxLength={6} onChange={e=>setOtp(e.target.value)}/></label>
      {options?.passkeys && <button className="secondary" onClick={()=>run(async()=>{
        const {startAuthentication}=await import("@simplewebauthn/browser");
        const {options,key}=await send("/auth/passkey/options",{});
        return send("/auth/passkey",{key,response:await startAuthentication({optionsJSON:options}),otp});
      })}>{t("Usar chave de acesso")}</button>}
      {!window.Capacitor?.isNativePlatform?.() && options?.google && <Google clientId={options.google} onCredential={credential=>run(()=>send("/auth/google",{credential,otp}))}/>}
      {options?.email ? <>
        <p>{t("Informe seu email verificado acima e solicite um código de recuperação.")}</p>
        <button className="secondary" disabled={!form.email} onClick={()=>run(async()=>{
          await send("/auth/recover",{email:form.email}); return <StatusLabel label="Se o email for elegível, o código chegará em breve."/>;
        })}>{t("Solicitar recuperação")}</button>
        <label>{t("Código do email")}<input value={code} onChange={e=>setCode(e.target.value)}/></label>
        <label>{t("Nova senha")}<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <button className="secondary" disabled={!code||password.length<10} onClick={()=>run(async()=>{
          await send("/auth/reset",{email:form.email,password,code,otp}); setPassword(""); setCode(""); return <StatusLabel label="Senha alterada. Entre com a nova senha."/>;
        })}>{t("Redefinir senha")}</button>
      </> : options && <p>{t("Recuperação por email indisponível neste servidor.")}</p>}
      {penalty && <>
        <label>{t("Recorrer da punição")}<textarea maxLength={1500} value={appeal} onChange={e=>setAppeal(e.target.value)}/></label>
        <button className="secondary" onClick={()=>run(async()=>{
          setResult(null);
          await send("/auth/appeal",{email:form.email,password:form.password,otp,message:appeal});
          setAppeal(""); return <StatusLabel label="Recurso enviado à equipe."/>;
        })}>{t("Enviar recurso")}</button>
        <button className="secondary" type="button" onClick={()=>run(async()=>{
          setResult(null);
          const current=generation.current;
          const response=await send("/auth/appeal/status",{email:form.email,password:form.password,otp});
          if (generation.current===current) setResult(response);
        })}>{t("Consultar último recurso")}</button>
        {result && <AppealStatus appeal={result.appeal}/>}
      </>}
      {notice && <p role="status">{notice}</p>}
    </fieldset>
  </details>;
}

export function Security({user,onLogout}) {
  const { t, locale } = useLanguage();
  const date = value => new Date(value).toLocaleString(locale);
  const [data,setData]=useState(null), [notice,setNotice]=useState(""), [busy,setBusy]=useState(false);
  const [password,setPassword]=useState(""), [otp,setOtp]=useState(""), [code,setCode]=useState("");
  const [setup,setSetup]=useState(null), [appeals,setAppeals]=useState([]);
  const [confirmation,setConfirmation]=useState("");
  const base="/me/security";
  const proof={password,otp};
  async function run(action) {
    setBusy(true); setNotice("");
    try {
      const result=await action?.();
      setData(await api(base));
      if (user.title==="dev") setAppeals(await api("/appeals"));
      if (action) {setPassword("");setOtp("");setNotice(React.isValidElement(result) ? result : <StatusLabel label="Segurança atualizada."/>);}
    } catch (e) {setNotice(e.message);} finally {setBusy(false);}
  }
  return <details className="settings card security-panel" onToggle={e=>{
    if (e.target!==e.currentTarget) return;
    if (e.currentTarget.open) run();
    else {setPassword("");setOtp("");setSetup(null);setCode("");setAppeals([]);setData(null);}
  }}>
    <summary>{t("Segurança e dispositivos")}</summary>
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{t("Consultando conta…")}</p>}
    {data && <fieldset disabled={busy}>
      {data.appeal && <AppealStatus appeal={data.appeal}/>}
      <h3>{t("Sessões ativas")}</h3>
      {data.sessions.map(row=><div key={row.id} className="session-item">
        <strong>{row.current?t("Este dispositivo"):t("Outro acesso")} · {date(row.last_seen)}</strong>
        <small>{row.device}</small>
        {!row.current && <button className="secondary" onClick={()=>run(()=>api(base+"/sessions/"+row.id,{method:"DELETE"}))}>{t("Encerrar sessão")}</button>}
      </div>)}
      <button className="secondary" onClick={()=>run(()=>api(base+"/sessions/others",{method:"DELETE"}))}>{t("Encerrar outras sessões")}</button>
      <h3>{data.verified?t("Email confirmado"):t("Email não confirmado")}</h3>
      {!data.verified && (data.email ? <>
        <button className="secondary" onClick={()=>run(async()=>{await send(base+"/verify",{});return <StatusLabel label="Verifique seu email."/>;})}>{t("Enviar código")}</button>
        <label>{t("Código recebido")}<input value={code} onChange={e=>setCode(e.target.value)}/></label>
        <button className="secondary" disabled={!code} onClick={()=>run(()=>send(base+"/verify",{code}))}>{t("Confirmar email")}</button>
      </> : <p>{t("O servidor ainda não envia emails.")}</p>)}
      <h3>{t("Acesso à conta")}</h3>
      <p>{t("Confirme a senha antes de alterar seus métodos de entrada. A ativação do segundo fator encerra as outras sessões.")}</p>
      <label>{t("Senha atual")}<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
      {setup && <><p>{t("Escaneie o QR no autenticador ou copie a chave. Guarde uma cópia em local seguro antes de ativar.")}</p>
        <QRCodeSVG value={setup.uri} marginSize={4} size={180}/><code>{setup.key}</code></>}
      {(setup||data.totp) && <label>{t("Código do autenticador")}<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value)}/></label>}
      {setup ? <button className="primary" onClick={()=>run(async()=>{await send(base+"/otp/enable",{otp});setSetup(null);})}>{t("Ativar segundo fator")}</button> :
        <button className="secondary" disabled={!password} onClick={()=>run(async()=>{
          if (data.totp) await send(base+"/otp/disable",proof);
          else setSetup(await send(base+"/otp/start",proof));
        })}>{data.totp?t("Desativar segundo fator"):t("Configurar autenticador")}</button>}
      {data.passkeys && <>
        <button className="secondary" disabled={!password} onClick={()=>run(async()=>{
          const {startRegistration}=await import("@simplewebauthn/browser");
          const {options,key}=await send(base+"/passkey/options",proof);
          await send(base+"/passkey",{key,response:await startRegistration({optionsJSON:options})});
        })}>{t("Adicionar chave de acesso")}</button>
        {data.passkeys.map(k=><button className="secondary" key={k.id} disabled={!password} onClick={()=>run(()=>send(base+"/passkey/"+k.id,proof,"DELETE"))}>{t("Remover chave de")} {date(k.created_at)}</button>)}
      </>}
      {!window.Capacitor?.isNativePlatform?.() && data.google && (data.linked ? <button className="secondary" disabled={!password} onClick={()=>run(()=>send(base+"/google",{...proof,unlink:true}))}>{t("Desvincular Google")}</button> :
        <Google clientId={data.google} onCredential={credential=>run(()=>send(base+"/google",{...proof,credential}))}/>)}
      <details><summary>{t("Atividade recente")}</summary>
        {data.events.map((e,i)=><p key={i}>{date(e.at)} · {locale==="en" && Object.hasOwn(eventNames,e.action) ? eventNames[e.action] : e.action} · {e.device}</p>)}
      </details>
      <details><summary>{t("Excluir minha conta")}</summary>
        <p>{t("Exclusão definitiva do perfil, mensagens e arquivos. Exporte seus dados antes. Cópias de outros usuários, registros administrativos e backups podem permanecer durante a retenção.")}</p>
        <label>{t("Digite EXCLUIR")} @{user.username}<input autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
        <button type="button" className="danger" disabled={!password||confirmation!=="EXCLUIR @"+user.username}
          onClick={async()=>{
            setBusy(true);
            try {
              await send(base+"/account",{...proof,confirmation},"DELETE");
              for(const key of Object.keys(localStorage)) if (key.startsWith("dt:openpgp:v1:"+user.id)||key==="datatree_preferences_"+user.id) localStorage.removeItem(key);
              localStorage.removeItem("datatree_token");
              onLogout();
            } catch(e){setBusy(false);setNotice(e.message);}
          }}>{t("Excluir definitivamente")}</button>
      </details>
      <ApiReference/>
      {user.title==="dev" && <Operations/>}
      {appeals.length>0 && <details><summary>{t("Recursos de punições")}</summary>
        <p>{t("A pessoa que recorreu poderá ler a decisão.")}</p>
        <p>{t("Registre a decisão aqui. A reversão da punição é feita na Moderação.")}</p>
        {appeals.map(a=><div key={a.id}><p>@{a.username} · {a.message}</p>
          {a.decision || <form onSubmit={e=>{e.preventDefault(); const decision=e.target.elements.decision.value;run(()=>send("/appeals/"+a.id,{decision,shareDecision:true},"PATCH"));}}>
            <input required aria-label={t("Decisão")} name="decision" maxLength={500}/><button className="secondary">{t("Registrar decisão")}</button></form>}
        </div>)}
      </details>}
    </fieldset>}
  </details>;
}
