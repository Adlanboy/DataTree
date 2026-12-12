import React, { useEffect, useState, useRef } from "react";
import { api } from "./api.js";
import { uploadKey } from "./ChatMedia.jsx";
import { backupName, fingerprint, generate, normalize, pinName, seal, unlock, unseal } from "./chat-keys.js";

export default function ChatSealed({ Modal, user, peer, message, onClose, onSent }) {
  const storage = backupName(user.id), pin = pinName(user.id,peer.id);
  const [keys,setKeys] = useState(null);
  const [saved,setSaved] = useState(() => localStorage.getItem(storage));
  const [secret,setSecret] = useState("");
  const [confirmed,setConfirmed] = useState("");
  const [trusted,setTrusted] = useState(() => localStorage.getItem(pin));
  const [error,setError] = useState(""),[busy,setBusy] = useState(false);
  const [draft,setDraft] = useState(""),[plain,setPlain] = useState("");
  const [refresh,setRefresh] = useState(0);
  const [importFile,setImportFile] = useState(null);
  const local = useRef(null), retry = useRef(null);
  const [unlocked,setUnlocked] = useState(false);
  const mounted = useRef(true);
  const path = "/messages/"+encodeURIComponent(peer.id);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current=false; local.current=null; };
  },[]);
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
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { if (mounted.current) setError(e.status ? e.message : "Falha ao verificar a chave, a frase secreta ou a assinatura. Nenhum texto foi enviado sem proteção."); }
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
  function download() {
    const url = URL.createObjectURL(new Blob([saved],{type:"application/pgp-keys"}));
    const anchor = document.createElement("a");
    anchor.href=url;
    anchor.download="datatree-backup.asc";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url),500);
  }
  async function send() {
    if (!retry.current) retry.current=await seal(local.current,keys.theirs,trusted,{
      sender:user.id,recipient:peer.id,nonce:uploadKey(),text:draft.trim(),
    });
    if (!mounted.current) return;
    await api(path+"/sealed",{method:"POST",body:JSON.stringify(retry.current)});
    if (mounted.current) onSent();
  }
  return <Modal title="Texto protegido • OpenPGP" className="chat-studio" onClose={onClose} busy={busy}>
    <p>Somente o texto enviado nesta janela usa criptografia de ponta a ponta. Destino e horário são visíveis ao servidor.
      O campo habitual da conversa continua sem essa proteção.</p>
    {error && <p role="alert">{error}</p>}
    {!keys ? <p role="status">Consultando chaves…</p> : <>
      {keys.me && <p>Sua impressão digital<br/><code>{keys.me}</code></p>}
      {!unlocked && <>
        {!saved && <label>Importar cópia da chave privada protegida
          <input type="file" accept=".asc" onChange={(e) => setImportFile(e.target.files?.[0])}/></label>}
        {!keys.mine && <p>Guarde uma cópia da chave privada e sua frase. Não há recuperação da frase nem substituição automática da chave.</p>}
        <label>Frase secreta da chave
          <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)}/></label>
        <button className="primary" type="button"
          disabled={busy || secret.length<14 || !!(keys.mine && !saved && !importFile)} onClick={() => run(openKey)}>
          {saved || importFile ? "Desbloquear nesta janela" : "Criar e publicar chave pública"}</button>
        <small>Use 14 ou mais caracteres e uma frase diferente da senha da conta.</small>
      </>}
      {saved && <button type="button" className="secondary" onClick={download}>Baixar cópia protegida da chave privada</button>}
      {unlocked && keys.me && (!keys.peer ? <p role="status">A outra conta ainda não publicou sua chave.</p>
        : trusted !== keys.peer ? <>
          {trusted && <p role="alert">A chave mudou. Confirme novamente com a pessoa antes de prosseguir.</p>}
          <label>Peça a @{peer.username} a impressão digital por outro canal confiável e digite-a aqui
            <input value={confirmed} autoComplete="off" onChange={(e) => setConfirmed(e.target.value)}/></label>
          <button className="secondary" type="button" disabled={normalize(confirmed)!==keys.peer}
            onClick={() => { localStorage.setItem(pin,keys.peer);setTrusted(keys.peer); }}>Confirmar chave de @{peer.username}</button>
        </> : <>
          <small>Chave verificada de @{peer.username}</small>
          {!message ? <>
            <label>Texto protegido<textarea value={draft} maxLength={5000} disabled={busy}
              onChange={(e) => { retry.current=null; setDraft(e.target.value); }}/></label>
            <button type="button" className="primary" disabled={busy || !draft.trim()}
              onClick={() => run(send)}>Assinar, criptografar e enviar</button>
          </> : plain ? <p className="chat-message-text">{plain}</p> :
            <button type="button" className="primary" disabled={busy} onClick={() => run(async () => {
              const text=await unseal(local.current,keys.theirs,trusted,message,user.id);
              if (mounted.current) setPlain(text);
            })}>Verificar assinatura e abrir</button>}
        </>)}
    </>}
    <button type="button" className="secondary" onClick={onClose}>Fechar e bloquear</button>
  </Modal>;
}
