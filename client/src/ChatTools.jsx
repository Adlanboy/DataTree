import {useLanguage} from "./Locale.jsx";
import { ChatReport } from "./ChatReports.jsx";
import React, { useEffect, useState, useRef, useLayoutEffect } from "react";
import { refreshOnEvents } from "./live.js";
import { api } from "./api.js";
import { uploadKey } from "./ChatMedia.jsx";

export function ChatText({ text }) {
  return <div className="chat-message-text">{text.split(/(\s+)/).map((part,index) => {
    try {
      if (!part.startsWith("/?") && !part.startsWith("https://") && !part.startsWith("http://")) return part;
      const url = new URL(part,window.location.origin);
      const internal = url.origin === window.location.origin && url.pathname === "/" &&
        ["profile","post","space"].some((key) => url.searchParams.has(key));
      if (internal || url.origin === "https://www.openstreetmap.org")
        return <a key={index} href={url.href} rel="noopener noreferrer" target="_blank">{part}</a>;
    } catch { /* Render other strings as plain text. */ }
    return part;
  })}</div>;
}

export function MessageMenu({ Modal, message, own, contacts, onClose, onUpdate, onFlash, canSend }) {
  const { t } = useLanguage();
  const [text,setText] = useState(message.text);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [confirm,setConfirm] = useState("");
  const [to,setTo] = useState("");
  const ownFile=!!(own && message.attachment && !message.attachment.unavailable);
  const [includeFile,setIncludeFile]=useState(ownFile && !message.text);
  const retryKey=useRef(null);
  async function change(action,value) {
    if (busy) return;
    setBusy(true);
    try {
      if (action === "forward") {
        const body=JSON.stringify({to,text:message.text||"",forwardId:message.id,forwardFile:ownFile&&includeFile});
        if (retryKey.current?.body!==body) retryKey.current={body,key:uploadKey()};
        await api("/messages",{method:"POST",headers:{"X-Message-Key":retryKey.current.key},body});
        onFlash(t("Mensagem encaminhada."));
      } else {
        const row = await api("/messages/item/"+encodeURIComponent(message.id),
          {method:"PATCH",body:JSON.stringify({action,value})});
        onUpdate(row);
      }
      onClose();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <Modal title={t("Opções da mensagem")} onClose={onClose} busy={busy} className="chat-studio">
    <p className="chat-sample">{message.text || (message.sealed ? t("Mensagem protegida") : t("Anexo"))}</p>
    {error && <p role="alert">{error}</p>}
    {confirm ? <>
      <p>{confirm === "delete" ? t("Apagar para todos? O arquivo original continuará na biblioteca, se houver.") : t("Apagar apenas do seu histórico?")}</p>
      <button className="primary" type="button" disabled={busy} onClick={() => change(confirm,true)}>{t("Confirmar exclusão")}</button>
      <button className="secondary" type="button" onClick={() => setConfirm("")}>{t("Cancelar")}</button>
    </> : <>
      {canSend && <div className="chat-tool-row" aria-label={t("Reagir")} role="group">
        {["❤️","👍","😂","😮","😢","🙏"].map((emoji) => <button className="secondary" key={emoji} type="button"
          aria-pressed={message.reaction === emoji} onClick={() => change("reaction",message.reaction === emoji ? "" : emoji)}>{emoji}</button>)}
      </div>}
      <div className="chat-tool-row">
        <button type="button" className="secondary" onClick={() => change("favorite",!message.favorite)}>{message.favorite ? t("Tirar dos favoritos") : t("Favoritar")}</button>
        <button type="button" className="secondary" onClick={() => change("pinned",!message.pinned)}>{message.pinned ? t("Desafixar") : t("Fixar para mim")}</button>
      </div>
      {!own && <ChatReport message={message} onClose={onClose} onFlash={onFlash}/> }
      {canSend && own && message.text && <details><summary>{t("Editar texto")}</summary>
        <textarea value={text} maxLength={5000} aria-label={t("Novo texto")} onChange={(e) => setText(e.target.value)}/>
        <button type="button" className="primary" disabled={!text.trim() || text === message.text} onClick={() => change("edit",text)}>{t("Salvar texto")}</button>
      </details>}
      {(message.text || ownFile) && !message.once && !message.sealed && !message.expires_at && contacts.length>0 &&
      <details><summary>{ownFile?t("Encaminhar mensagem"):t("Encaminhar texto")}</summary>
        {ownFile && <label><input type="checkbox" disabled={busy || !message.text} checked={includeFile}
          onChange={e=>setIncludeFile(e.target.checked)}/> {t("Compartilhar também")} {message.attachment.name}</label>}
        <select aria-label={t("Destinatário")} disabled={busy} value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">{t("Selecione a conversa")}</option>
          {contacts.map((contact) => <option value={contact.id} key={contact.id}>@{contact.username}</option>)}
        </select>
        <button type="button" className="secondary" disabled={busy || !to} onClick={() => change("forward")}>{t("Encaminhar")}</button>
      </details>}
      <div className="chat-tool-row">
        <button className="secondary" type="button" onClick={() => setConfirm("hide")}>{t("Apagar para mim")}</button>
        {own && <button className="secondary" type="button" onClick={() => setConfirm("delete")}>{t("Apagar para todos")}</button>}
      </div>
    </>}
  </Modal>;
}

export function useChatStatus(contact,active,recording,access) {
  const last = useRef(0), [typing,setTyping] = useState(0);
  const broadcast = !!contact && active && access.broadcast;
  useEffect(() => {
    if (!broadcast) return;
    const update = (mode) => api("/messages/activity/"+encodeURIComponent(contact),{
      method:"PUT",body:JSON.stringify({mode}),
    }).catch(() => {});
    const mode = recording ? "recording" : typing ? "typing" : "idle";
    update(mode);
    const timer = setInterval(() => update(mode), mode === "idle" ? 30000 : 4000);
    const end = typing && setTimeout(() => setTyping(0),4200);
    return () => { clearInterval(timer); clearTimeout(end); };
  },[broadcast,contact,typing,recording]);
  useEffect(() => { setTyping(0); },[contact]);
  return () => {
    if (!broadcast || Date.now()-last.current<1500) return;
    last.current = Date.now();
    setTyping(last.current);
  };
}

export function Activity({ status, username }) {
  const { t, locale } = useLanguage();
  const [time,setTime] = useState(Date.now());
  useEffect(() => {
    if (!status) return;
    setTime(Date.now());
    const timer = setInterval(() => setTime(Date.now()),2000);
    return () => clearInterval(timer);
  },[status]);
  if (!status) return <span>@{username}</span>;
  const delta = time-status.at;
  let label = delta < 45000 ? "Online" : t("Visto em") + " " + new Date(status.at).toLocaleString(locale);
  if (delta < 6500 && status.mode !== "idle") label = status.mode === "typing" ? t("Digitando…") : t("Gravando áudio…");
  return <span role="status">{label}</span>;
}

export function ChatMore({ conversation, contact, onClose, onFlash, onRefresh, onOpen, ttl, setTtl, onLocation, onCall }) {
  const { t, locale } = useLanguage();
  const [panel,setPanel] = useState(null), [rows,setRows] = useState([]), [error,setError] = useState("");
  const [sendAt,setSendAt] = useState(""), [text,setText] = useState(""), [busy,setBusy] = useState(false);
  const key = useRef(uploadKey());
  const path = "/messages/"+encodeURIComponent(contact.id)+"/";
  async function show(name) {
    setError("");
    try {
      const data = await api(path+name);
      setRows(data);
      setPanel(name);
    } catch (e) { setError(e.message); }
  }
  async function run(fn) {
    if (busy) return;
    setBusy(true);
    try { await fn(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function saveView(value) {
    run(async () => {
      await api("/conversations/"+encodeURIComponent(contact.id)+"/view",{method:"PATCH",body:JSON.stringify(value)});
      await onRefresh();
      onClose();
    });
  }
  // getCurrentPosition cannot be aborted. Invalidate its callbacks before a
  // different conversation or a revoked permission can receive the result.
  const canLocate = !!onLocation;
  const pendingLocation = useRef(null);
  const [locating,setLocating] = useState(false);
  useLayoutEffect(() => {
    setLocating(false);
    return () => { pendingLocation.current = null; };
  },[contact.id,canLocate]);
  function cancelLocation() {
    pendingLocation.current = null;
    setLocating(false);
  }
  function locate() {
    if (!canLocate || pendingLocation.current) return;
    const job = {};
    pendingLocation.current = job;
    setError("");
    setLocating(true);
    const fail = (message) => {
      if (pendingLocation.current !== job) return;
      cancelLocation();
      setError(message);
    };
    try {
      if (!navigator.geolocation) return fail(t("Localização indisponível neste aparelho."));
      navigator.geolocation.getCurrentPosition(({coords}) => {
        if (pendingLocation.current !== job) return;
        const {latitude,longitude} = coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            Math.abs(latitude)>90 || Math.abs(longitude)>180) return fail(t("Localização inválida. Tente novamente."));
        const lat=latitude.toFixed(2), lon=longitude.toFixed(2);
        cancelLocation();
        onLocation(t("Localização aproximada")+" https://www.openstreetmap.org/?mlat="+lat+"&mlon="+lon+"#map=13/"+lat+"/"+lon);
        onFlash(t("Confira o link de localização antes de enviar."));
        onClose();
      }, () => fail(t("A localização não foi liberada.")), {timeout:10000,enableHighAccuracy:false});
    } catch { fail(t("Localização indisponível neste aparelho.")); }
  }
  return <section className="chat-studio" aria-label={t("Ferramentas da conversa")}>
    {error && <p role="alert">{error}</p>}
    {locating && <div className="chat-tool-row">
      <p role="status">{t("Obtendo a localização aproximada…")}</p>
      <button type="button" className="secondary" onClick={cancelLocation}>{t("Cancelar localização")}</button>
    </div>}
    {panel && <button type="button" className="secondary" onClick={() => setPanel(null)}>{t("Voltar às opções")}</button>}
    {panel === "marked" && <>
      {!rows.length && <p>{t("Não há mensagens marcadas.")}</p>}
      {rows.map((row) => <button key={row.id} type="button" className="secondary chat-sample"
        onClick={() => onOpen(row.id)}>{row.pinned ? t("Fixada") : t("Favorita")} · {row.text || t("Anexo")}</button>)}
    </>}
    {panel === "schedule" && <>
      <small>{t("O servidor protege o texto até o envio. Depois, ele vira uma mensagem comum, sem proteção de ponta a ponta.")}</small>
      <label>{t("Mensagem agendada")}<textarea maxLength={5000} value={text} onChange={(e) => { key.current=uploadKey(); setText(e.target.value); }}/></label>
      <label>{t("Data e hora locais")}<input type="datetime-local" value={sendAt} onChange={(e) => { key.current=uploadKey(); setSendAt(e.target.value); }}/></label>
      <button type="button" className="primary" disabled={busy || !text.trim() || !sendAt} onClick={() => run(async () => {
        await api(path+"schedule",{method:"POST",headers:{"X-Message-Key":key.current},
          body:JSON.stringify({text,sendAt:new Date(sendAt).toISOString()})});
        setText(""); setSendAt(""); key.current=uploadKey();
        await show(panel);
      })}>{t("Agendar")}</button>
      {rows.map((row) => <div key={row.id}>
        <p className="chat-sample">{new Date(row.send_at).toLocaleString(locale)} · {row.text} {row.failed ? t("· Envio impedido") : ""}</p>
        {!!row.failed && !!row.text && <button type="button" className="secondary" disabled={busy || !!text || !!sendAt}
          onClick={() => { key.current=uploadKey(); setText(row.text); setSendAt(""); }}>
          {t("Copiar para novo agendamento")}
        </button>}
        <button className="secondary" type="button" disabled={busy} onClick={() => run(async () => {
          await api("/messages/schedule/"+encodeURIComponent(row.id),{method:"DELETE"});
          await show(panel);
        })}>{t("Cancelar agendamento")}</button>
      </div>)}
    </>}
    {!panel && !locating && <>
      {onCall && <div className="chat-tool-row">
        <button className="secondary" type="button" onClick={() => onCall("audio")}>{t("Chamada de voz")}</button>
        <button className="secondary" type="button" onClick={() => onCall("video")}>{t("Videochamada")}</button>
      </div>}
      {conversation && <>
        <button className="secondary" type="button" disabled={busy} onClick={() => saveView({archived:!conversation.archived})}>
          {conversation.archived ? t("Desarquivar conversa") : t("Arquivar conversa")}</button>
        <button className="secondary" type="button" onClick={() => show("marked")}>{t("Fixadas e favoritas")}</button>
        <label>{t("Papel de parede")}<select disabled={busy} value={conversation.wallpaper || "plain"} onChange={(e) => saveView({wallpaper:e.target.value})}>
          <option value="plain">{t("Liso")}</option><option value="dots">{t("Pontos")}</option><option value="grid">{t("Grade")}</option><option value="lines">{t("Linhas")}</option>
        </select></label>
      </>}
      <button className="secondary" type="button" onClick={() => show("schedule")}>{t("Agendar mensagem")}</button>
      {onLocation && <button className="secondary" type="button" disabled={busy} onClick={locate}>{t("Inserir localização aproximada no rascunho")}</button>}
      <label>{t("Validade do próximo texto simples")}<select value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>
        <option value="0">{t("Sem limite")}</option><option value="60">{t("1 minuto")}</option>
        <option value="3600">{t("1 hora")}</option><option value="86400">{t("1 dia")}</option>
      </select></label>
      <button className="secondary" type="button" onClick={() => {
        onClose();
        window.dispatchEvent(new window.CustomEvent("root-ai",{detail:{contactId:contact.id}}));
      }}>{t("Abrir ROOT AI")}</button>
    </>}
  </section>;
}

export function ChatRequests({live,onFlash,onSelect}) {
  const { t } = useLanguage();
  const [rows,setRows]=useState([]);
  const [busy,setBusy]=useState(false);
  useEffect(() => refreshOnEvents({target:live,type:"messages",interval:30000,load:async (signal) => {
    try {
      const list=await api("/me/chat-requests",{signal});
      if (!signal.aborted && Array.isArray(list)) setRows(list);
    } catch { /* A transient failure should not interrupt the conversation. */ }
  }}),[live]);
  async function decide(person,state) {
    setBusy(true);
    try {
      await api("/me/chat-requests/"+encodeURIComponent(person.id),{method:"PATCH",body:JSON.stringify({state})});
      setRows((list) => list.filter((row) => row.id!==person.id));
      if (state==="accepted") onSelect(person);
    } catch (error) { onFlash(error.message); }
    finally { setBusy(false); }
  }
  if (!rows.length) return null;
  return <details className="card">
    <summary>{t("Solicitações de mensagens")} ({rows.length})</summary>
    {rows.map((row) => <div className="chat-tool-row" key={row.id}>
      <span>@{row.username}</span>
      <button type="button" disabled={busy} className="secondary" onClick={() => decide(row,"accepted")}>{t("Aceitar")}</button>
      <button type="button" disabled={busy} className="secondary" onClick={() => decide(row,"denied")}>{t("Recusar")}</button>
    </div>)}
  </details>;
}
