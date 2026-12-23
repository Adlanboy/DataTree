import React, { useState } from "react";
import { useLanguage } from "./Locale.jsx";

export default function KeyPassphrase({ busy, replace }) {
  const { t } = useLanguage();
  const [editing,setEditing]=useState(false);
  const [current,setCurrent]=useState("");
  const [next,setNext]=useState("");
  const [repeat,setRepeat]=useState("");
  const [notice,setNotice]=useState("");
  function clear() {
    setCurrent(""); setNext(""); setRepeat("");
    setEditing(false);
  }
  const short=next.length<14;
  const mismatch=repeat!==next;
  const unchanged=next===current;
  const invalid=!current || short || mismatch || unchanged;
  async function submit() {
    if (busy || invalid) return;
    setNotice("");
    // Clear the form independently of the result. A failed rewrite never
    // leaves an old passphrase visible to the next person using this panel.
    clear();
    if (await replace(current,next)) setNotice("Frase alterada neste dispositivo. Baixe uma nova cópia protegida e guarde a frase separadamente.");
  }
  return <>
    {notice && <p role="status">{t(notice)}</p>}
    {!editing ? <button type="button" className="secondary" disabled={busy}
      onClick={()=>{setNotice("");setEditing(true);}}>{t("Alterar frase neste dispositivo")}</button>
    : <fieldset className="chat-studio" disabled={busy}>
      <legend>{t("Alterar frase neste dispositivo")}</legend>
      <small>{t("A chave pública e as conversas permanecem iguais. Cópias anteriores e outros dispositivos continuam usando a frase anterior.")}</small>
      <label>{t("Frase atual da chave")}<input type="password" autoComplete="off" value={current} onChange={e=>setCurrent(e.target.value)} /></label>
      <label>{t("Nova frase da chave")}<input type="password" autoComplete="off" minLength={14} value={next} onChange={e=>setNext(e.target.value)} /></label>
      <small>{t("Use 14 ou mais caracteres e uma frase diferente da senha da conta.")}</small>
      <label>{t("Repita a nova frase")}<input type="password" autoComplete="off" value={repeat} onChange={e=>setRepeat(e.target.value)} /></label>
      {next && unchanged && <small role="status">{t("Escolha uma frase diferente da atual.")}</small>}
      {repeat && mismatch && <small role="status">{t("As duas novas frases precisam ser iguais.")}</small>}
      <div className="chat-tool-row">
        <button type="button" className="secondary" onClick={clear}>{t("Cancelar")}</button>
        <button type="button" className="primary" disabled={invalid} onClick={submit}>{t("Salvar nova frase")}</button>
      </div>
    </fieldset>}
  </>;
}
