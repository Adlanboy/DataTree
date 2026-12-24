import { StatusLabel, useLanguage } from "./Locale.jsx";
import {cleanProtectedImage, ProtectedImageError} from "./protected-image.js";
import React, { useEffect, useState, useRef } from "react";
import { api } from "./api.js";
import { plugins, saveDocument } from "./native-bridge.js";
import { AudioPlayer, ChatStudio, uploadKey } from "./ChatMedia.jsx";
import KeyPassphrase from "./KeyPassphrase.jsx";
import { changePassphrase, backupName, fingerprint, generate, normalize, pinName, seal, unlock, readProtectedMessage, openProtectedFile, validProtectedFile } from "./chat-keys.js";

function InlineStudio({children,title}) {
  return <section aria-label={title} className="chat-studio">{children}</section>;
}

function VerifiedMedia({blob}) {
  const { t } = useLanguage();
  const [src,setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  },[blob]);
  if (src && blob.type.startsWith("image/")) return <img src={src} alt={t("Foto verificada")} draggable={false}/>;
  return src && <AudioPlayer label={t("Áudio verificado")} src={src}/>;
}

export default function ChatSealed({ Modal, user, peer, message, onClose, onSent }) {
  const { t, locale } = useLanguage();
  const storage = backupName(user.id), pin = pinName(user.id,peer.id);
  const [keys,setKeys] = useState(null);
  const [saved,setSaved] = useState(() => localStorage.getItem(storage));
  const [secret,setSecret] = useState("");
  const [confirmed,setConfirmed] = useState("");
  const [trusted,setTrusted] = useState(() => localStorage.getItem(pin));
  const [error,setError] = useState(""),[busy,setBusy] = useState(false);
  const [draft,setDraft] = useState(""),[plain,setPlain] = useState(null);
  const [ttl,setTtl] = useState(0);
  const [capturing,setCapturing] = useState(null);
  const [preview,setPreview] = useState(null);
  const [attachment,setAttachment] = useState(null);
  const pendingDownload = useRef(null), fileInput = useRef(null);
  const [refresh,setRefresh] = useState(0);
  const [importFile,setImportFile] = useState(null);
  const local = useRef(null), retry = useRef(null);
  const [unlocked,setUnlocked] = useState(false);
  const mounted = useRef(true);
  const path = "/messages/"+encodeURIComponent(peer.id);
  const reading = !!message;
  const intro = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    mounted.current = true;
    const panel=intro.current.parentElement;
    const idleMs=5*60*1000;
    let idleUntil=Date.now()+idleMs;
    let idleTimer;
    const interactions=["keydown","pointerdown","click","input","wheel"];
    function lock() {
      mounted.current=false;
      local.current=null;
      pendingDownload.current?.abort();
      retry.current=null;
    }
    function leave() {
      if (!mounted.current) return;
      lock();
      close.current?.();
    }
    function changed(event) {
      if (event.storageArea === localStorage && (event.key === null || event.key === pin || event.key === storage))
        leave();
    }
    const deadline = message?.expires_at ? Date.parse(message.expires_at) : null;
    function expired() {
      return Date.now()>=idleUntil || (deadline!==null && !(deadline>Date.now()));
    }
    function check() {
      if (expired() || (reading && local.current && document.visibilityState==="hidden")) leave();
    }
    function activity(event) {
      // Timers may have been suspended while the device slept. Check the
      // previous deadline before allowing the first input after waking.
      if (!mounted.current || expired()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        leave();
        return;
      }
      if (document.visibilityState==="hidden") return;
      idleUntil=Date.now()+idleMs;
      window.clearTimeout(idleTimer);
      idleTimer=window.setTimeout(leave,idleMs);
    }
    idleTimer=window.setTimeout(leave,idleMs);
    for (const type of interactions) panel.addEventListener(type,activity,true);
    window.addEventListener("focus",check);
    const timer = deadline !== null ? window.setTimeout(leave,Math.max(0,deadline-Date.now())) : null;
    document.addEventListener("visibilitychange",check);
    window.addEventListener("storage",changed);
    window.addEventListener("pagehide",leave);
    return () => {
      lock();
      window.clearTimeout(idleTimer);
      for (const type of interactions) panel.removeEventListener(type,activity,true);
      window.removeEventListener("focus",check);
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener("storage",changed);
      window.removeEventListener("pagehide",leave);
    };
  },[pin,storage,reading,message?.expires_at]);
  useEffect(() => {
    const controller = new AbortController();
    api(path+"/keys",{signal:controller.signal}).then(async (data) => {
      const mine = data.mine && await fingerprint(data.mine);
      const theirs = data.theirs && await fingerprint(data.theirs);
      if (!controller.signal.aborted) setKeys({...data,me:mine,peer:theirs});
    }).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  },[path,refresh]);
  async function run(action) {
    if (busy || !mounted.current) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) {
      if (!mounted.current) return;
      if (e.status) setError(e.message);
      else {
        const label = e instanceof ProtectedImageError ? e.message : action===saveFile || action===previewHere
          ? "Não foi possível verificar ou salvar o anexo. Confira a conexão e tente novamente."
          : "Confira as chaves, a frase, a assinatura e o formato do anexo. Nenhum conteúdo foi enviado sem proteção.";
        setError(<StatusLabel label={label} />);
      }
    }
    finally { if (mounted.current) setBusy(false); }
  }
  async function openKey() {
    if (importFile && importFile.size>32768) throw new Error("Arquivo de chave muito grande.");
    const armored = importFile ? await importFile.text() : saved || await generate(user.id,secret);
    const privateKey = await unlock(armored,secret);
    if (!mounted.current) return;
    const publicKey = privateKey.toPublic().armor();
    if (keys.mine && await fingerprint(publicKey)!==keys.me) throw new Error("Chave de outra conta.");
    if (!mounted.current) return;
    // Store before publishing so a storage failure cannot leave an unusable account key.
    localStorage.setItem(storage,armored);
    setSaved(armored);
    setSecret("");
    if (!keys.mine) {
      await api("/me/chat-key",{method:"PUT",body:JSON.stringify({publicKey})});
      setRefresh((value) => value+1);
    }
    if (!mounted.current) return;
    local.current = privateKey;
    setUnlocked(true);
  }
  async function replacePassphrase(current,next) {
    if (busy || !mounted.current || !unlocked || !saved) return false;
    setBusy(true);
    setError("");
    try {
      const updated=await changePassphrase(saved,current,next,keys.me);
      if (!mounted.current || localStorage.getItem(storage)!==saved) return false;
      localStorage.setItem(storage,updated);
      setSaved(updated);
      return true;
    } catch {
      if (mounted.current) setError(<StatusLabel label="Não foi possível alterar a frase. Confira a frase atual e o armazenamento do aparelho." />);
      return false;
    } finally { if (mounted.current) setBusy(false); }
  }
  async function download() {
    const blob=new Blob([saved],{type:"application/pgp-keys"});
    const documents=plugins()?.DataTreeDocuments;
    if (documents) {
      const controller=new AbortController();
      pendingDownload.current=controller;
      try { await saveDocument(documents,new Response(blob),"datatree-backup.asc",controller.signal); }
      catch {
        if (mounted.current) setError(<StatusLabel label="Não foi possível salvar a cópia protegida da chave." />);
      } finally { pendingDownload.current=null; }
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href=url;
    anchor.download="datatree-backup.asc";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url),500);
  }
  async function openMessage() {
    const controller = new AbortController();
    pendingDownload.current=controller;
    try {
      // Old servers support the original lookup, including expiry and hiding.
      const id=encodeURIComponent(message.id);
      const suffix=keys.supportsVisibility ? "/keys?messageId="+id : "/original/"+id;
      const grant=await api(path+suffix,{signal:controller.signal,cache:"no-store"});
      if (!mounted.current) return;
      if (keys.supportsVisibility
        ? (grant.nonce!==message.sealed.nonce || grant.mine!==keys.mine || grant.theirs!==keys.theirs)
        : (grant.id!==message.id || grant.sender_id!==message.sender_id)) throw new Error();
    } catch {
      if (mounted.current) setError(<StatusLabel label="Não foi possível confirmar o acesso à mensagem. Verifique a conexão e reabra a conversa." />);
      return;
    } finally { pendingDownload.current=null; }
    const text=await readProtectedMessage(local.current,keys.theirs,trusted,message,user.id);
    if (mounted.current) setPlain(text);
  }
  const previewHere = () => saveFile(true);
  async function saveFile(previewOnly=false) {
    const controller = new AbortController();
    pendingDownload.current=controller;
    const {armored}=await api(path+"/sealed/"+encodeURIComponent(message.id)+"/attachment",{signal:controller.signal});
    if (!mounted.current) return;
    const {name,data}=await openProtectedFile(local.current,keys.theirs,trusted,message,user.id,armored);
    if (!mounted.current) return;
    if (previewOnly) {
      if (/\.wav$/i.test(name)) setPreview(new Blob([data],{type:"audio/wav"}));
      else {
        if (!/\.(png|jpe?g)$/i.test(name)) throw new Error();
        const png=/\.png$/i.test(name);
        const pixels=await cleanProtectedImage(data,png,256*1024);
        if (mounted.current) setPreview(new Blob([pixels],{type:png ? "image/png" : "image/jpeg"}));
      }
      return;
    }
    const blob=new Blob([data],{type:"application/octet-stream"});
    const documents=plugins()?.DataTreeDocuments;
    if (documents) return saveDocument(documents,new Response(blob),name,controller.signal);
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement("a");
    anchor.href=url;
    anchor.download=name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function send() {
    if (capturing) return;
    if (!retry.current) retry.current=await seal(local.current,keys.theirs,trusted,{
      sender:user.id,recipient:peer.id,nonce:uploadKey(),text:draft.trim() || "Anexo protegido",
      ...(ttl ? {expiresAt:new Date(Date.now()+ttl*1000).toISOString()} : {}),
    },attachment);
    if (!mounted.current) return;
    await api(path+"/sealed",{method:"POST",body:JSON.stringify(retry.current)});
    if (mounted.current) onSent();
  }
  return <Modal title={t("Texto protegido • OpenPGP")} className="chat-studio" onClose={onClose} busy={busy}>
    <p ref={intro}>{t("O texto e o anexo enviados nesta janela usam criptografia de ponta a ponta. Destino, horário e tamanho aproximado são visíveis ao servidor. O campo habitual da conversa continua sem essa proteção.")}</p>
    <small>{t("Após 5 minutos sem interação nesta janela, a chave é bloqueada e o rascunho local é descartado.")}</small>
    {error && <p role="alert">{error}</p>}
    {!keys ? <p role="status">{t("Consultando chaves…")}</p> : <>
      {keys.me && <p>{t("Sua impressão digital")}<br/><code>{keys.me}</code></p>}
      {!unlocked && <>
        {!saved && <label>{t("Importar cópia da chave privada protegida")}
          <input type="file" accept=".asc" onChange={(e) => setImportFile(e.target.files?.[0])}/></label>}
        {!keys.mine && <p>{t("Guarde uma cópia da chave privada e sua frase. Não há recuperação da frase nem substituição automática da chave.")}</p>}
        <label>{t("Frase secreta da chave")}
          <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)}/></label>
        <button className="primary" type="button"
          disabled={busy || secret.length<14 || !!(keys.mine && !saved && !importFile)} onClick={() => run(openKey)}>
          {saved || importFile ? t("Desbloquear nesta janela") : t("Criar e publicar chave pública")}</button>
        <small>{t("Use 14 ou mais caracteres e uma frase diferente da senha da conta.")}</small>
      </>}
      {saved && <button type="button" className="secondary" disabled={busy} onClick={()=>run(download)}>{t("Baixar cópia protegida da chave privada")}</button>}
      {unlocked && keys.me && !reading && !capturing &&
        <KeyPassphrase busy={busy} replace={replacePassphrase} />}
      {unlocked && keys.me && (!keys.peer ? <p role="status">{t("A outra conta ainda não publicou sua chave.")}</p>
        : trusted !== keys.peer ? <>
          {trusted && <p role="alert">{t("A chave mudou. Confirme novamente com a pessoa antes de prosseguir.")}</p>}
          <label>{t("Peça a @")}{peer.username} {t("a impressão digital por outro canal confiável e digite-a aqui")}
            <input value={confirmed} autoComplete="off" onChange={(e) => setConfirmed(e.target.value)}/></label>
          <button className="secondary" type="button" disabled={normalize(confirmed)!==keys.peer}
            onClick={() => { localStorage.setItem(pin,keys.peer);setTrusted(keys.peer); }}>{t("Confirmar chave de @")}{peer.username}</button>
        </> : <>
          <small>{t("Chave verificada de @")}{peer.username}</small>
          {!message ? <>
            <label>{t("Texto protegido")}<textarea value={draft} maxLength={5000} disabled={busy}
              onChange={(e) => { retry.current=null; setDraft(e.target.value); }}/></label>
            {capturing ? <ChatStudio ModeModal={InlineStudio} mode={capturing} text="" onRecord={()=>{}}
              onClose={()=>setCapturing(null)} onProtectedMedia={file=>{
                retry.current=null;
                setAttachment(file);
                setCapturing(null);
              }}/> : <>
            {keys.supportsExpiry && <label>{t("Validade da mensagem protegida")}
              <select value={ttl} disabled={busy} onChange={e=>{
                retry.current=null;
                setTtl(Number(e.target.value));
              }}>
                <option value="0">{t("Sem limite")}</option><option value="60">{t("1 minuto")}</option>
                <option value="3600">{t("1 hora")}</option><option value="86400">{t("1 dia")}</option>
              </select>
            </label>}
            {ttl>0 && <small>{t("O prazo inclui o anexo e começa ao enviar. Cópias já salvas não expiram.")}</small>}
            {!attachment && <div className="chat-tool-row">
              <button type="button" className="secondary" disabled={busy}
                onClick={()=>{setError("");setCapturing("audio");}}>{t("Gravar áudio protegido")}</button>
              <button type="button" className="secondary" disabled={busy}
                onClick={()=>{setError("");setCapturing("camera");}}>{t("Tirar foto protegida")}</button>
            </div>}
            <label>{t("Anexo protegido opcional")}
              <input ref={fileInput} type="file" accept=".txt,.png,.jpg,.jpeg,.wav" disabled={busy} onChange={e=>{
                const file=e.target.files?.[0];
                retry.current=null;
                setAttachment(file || null);
                setError("");
              }}/>
            </label>
            <small>{t("TXT UTF-8, PNG, JPEG ou WAV PCM 16 bits sem metadados, até 256 KiB. Para WAV, atualize os dois aparelhos. Fotos estáticas de até 4 megapixels são recodificadas sem os metadados originais antes do envio. O servidor não consegue verificar esses arquivos com antivírus.")}</small>
            {attachment && <small>{attachment.name} · {Math.ceil(attachment.size/1024)} KiB</small>}
            {attachment && <button type="button" disabled={busy} className="secondary" onClick={()=>{
              fileInput.current.value="";
              retry.current=null;
              setAttachment(null);
              setError("");
            }}>{t("Retirar anexo")}</button>}
            {attachment && !validProtectedFile(attachment) && <p role="alert">{t("Escolha um arquivo válido e não vazio. Use um nome simples com até 120 caracteres.")}</p>}
            <button type="button" className="primary" disabled={busy || (attachment ? !validProtectedFile(attachment) : !draft.trim())}
              onClick={() => run(send)}>{t("Assinar, criptografar e enviar")}</button>
            </>}
          </> : plain ? <>
            {message.expires_at && <small>{t("Expira")} <time dateTime={message.expires_at}>{new Date(message.expires_at).toLocaleString(locale)}</time></small>}
            <p className="chat-message-text">{plain.text}</p>
            {plain.file && <>
              <p>{plain.file.name} · {Math.ceil(plain.file.size/1024)} KiB</p>
              {/\.(wav|jpg|jpeg|png)$/i.test(plain.file.name) && (preview ? <VerifiedMedia blob={preview}/> :
                <button type="button" className="secondary" disabled={busy} onClick={()=>run(previewHere)}>
                  {/\.wav$/i.test(plain.file.name) ? t("Verificar e ouvir aqui") : t("Verificar e ver aqui")}
                </button>)}
              <small>{t("Sem varredura de antivírus no servidor. Salve apenas arquivos esperados. A cópia salva ficará sem criptografia do DataTree.")}</small>
              <button type="button" className="secondary" disabled={busy} onClick={()=>run(saveFile)}>{t("Verificar e salvar anexo")}</button>
            </>}
          </> :
            <button type="button" className="primary" disabled={busy} onClick={() => run(openMessage)}>{t("Verificar assinatura e abrir")}</button>}
        </>)}
    </>}
    <button type="button" className="secondary" onClick={onClose}>{t("Fechar e bloquear")}</button>
  </Modal>;
}
