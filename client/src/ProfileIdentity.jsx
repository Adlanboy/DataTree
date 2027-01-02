import { requestNotice, StatusLabel, useLanguage } from "./Locale.jsx";
import React, { useState, useEffect } from "react";
import { api, request } from "./api.js";
import "./identity.css";

const badges = new Set(["Trajetória completa", "10 publicações"]);
const kinds = { personal: "Pessoal", creator: "Criador", business: "Empresa", organization: "Organização" };
const fields = [
  ["status","Status",100], ["interests","Interesses",320], ["skills","Habilidades e competências",320],
  ["education","Formação acadêmica",600], ["experience","Experiência profissional",1200], ["portfolio","Portfólio",1200],
];

export async function prepareProfilePhoto(file, cover = false) {
  if (cover) {
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
      throw new Error("Escolha uma capa JPG, PNG ou WebP de até 12 MB.");
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 400;
      const scale = Math.max(1200/bitmap.width,400/bitmap.height);
      const width = bitmap.width * scale, height = bitmap.height * scale;
      canvas.getContext("2d").drawImage(bitmap,(1200-width)/2,(400-height)/2,width,height);
      return canvas.toDataURL("image/jpeg",0.84);
    } finally { bitmap.close(); }
  }
  if (file.type !== "image/gif" || file.size > 256 * 1024)
    throw new Error("Escolha um GIF de até 256 KB.");
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Erro ao carregar GIF."));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

export function Cover({ identity, owner = false }) {
  const { t } = useLanguage();
  const [state, setState] = useState(null);
  const path = identity?.cover;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let src;
    request(path,{ signal: controller.signal }).then(response => response.blob()).then(blob => {
      if (controller.signal.aborted) return;
      src = URL.createObjectURL(blob);
      setState({ src, path });
    }).catch(() => { if (!controller.signal.aborted) setState({ path }); });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  },[path]);
  if (!owner && !path && (!identity || identity.theme === "mono")) return null;
  return <div className="profile-cover identity-cover" data-look={identity?.theme}>
    {path && state?.path === path && (state.src
      ? <img src={state.src} alt={t("Capa do perfil")} /> : <span role="status">{t("Capa indisponível")}</span>)}
  </div>;
}

export function Resume({ profile }) {
  const { t } = useLanguage();
  const data = profile?.identity;
  if (!data) return null;
  return <section className="resume" aria-label={t("Identidade profissional")} data-look={data.theme}>
    <div className="resume-badges">
      <span>{t(kinds[data.kind])}</span>
      {data.verified && <span>{t("✓ Nome verificado")}</span>}
      {data.friends && <span>{t("Amigos · Seguem um ao outro")}</span>}
      {data.badges?.map(badge => <span key={badge}>{badges.has(badge) ? t(badge) : badge}</span>)}
      {data.card && <a href={`/?card=${encodeURIComponent(profile.username)}`}>{t("Cartão público ↗")}</a>}
    </div>
    {fields.map(([key,label]) => data[key] ? <div key={key}><h3>{t(label)}</h3><p>{data[key]}</p></div> : null)}
  </section>;
}

export function ResumeFields({ form, setForm, disabled }) {
  const { t } = useLanguage();
  const data = form.identity || {};
  const edit = patch => setForm(current => ({ ...current, identity: { ...current.identity, ...patch } }));
  return <fieldset disabled={disabled}>
    <legend>{t("Identidade profissional")}</legend>
    <div className="profile-editor-fields">
      <label>{t("Tipo de perfil")}
        <select value={data.kind || "personal"} onChange={e => edit({ kind: e.target.value })}>
          {Object.entries(kinds).map(([value,label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>
      </label>
      <label>{t("Tema do perfil")}
        <select value={data.theme || "mono"} onChange={e => edit({ theme: e.target.value })}>
          <option value="mono">{t("Monocromático")}</option><option value="ink">{t("Tinta")}</option><option value="paper">{t("Papel")}</option>
        </select>
      </label>
      {fields.map(([key,label,maxLength]) => <label key={key} className={maxLength > 320 ? "profile-editor-wide" : ""}>{t(label)}
        {React.createElement(maxLength > 320 ? "textarea" : "input", {
          maxLength, value: data[key] || "", placeholder: key === "interests" ? t("Separe com vírgulas") : undefined,
          onChange: event => edit({ [key]: event.target.value }),
        })}
      </label>)}
      <small className="profile-editor-wide">{t("O tipo de perfil é autodeclarado e não concede permissões administrativas.")}</small>
    </div>
  </fieldset>;
}

function localTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

export function VisibilityFields({ user, form, setForm }) {
  const { t } = useLanguage();
  const policy = form.identity?.location || {};
  const edit = (patch, other = {}) => setForm(current => ({ ...current, ...other, identity: {
    ...current.identity, location: { ...current.identity?.location, ...patch },
  }}));
  return <>
    <label className="profile-editor-wide">{t("Proteção por faixa etária")}
      <select value={policy.age || "unknown"} disabled={user.identity?.location?.age === "minor"}
        onChange={e => edit({ age: e.target.value, marker: false }, e.target.value === "minor"
          ? { publicProfile: false, showOnMap: false, latitude: null, longitude: null } : {})}>
        <option value="unknown">{t("Não informada · Sem marcador")}</option>
        <option value="adult">{t("Declaro ter 18 anos ou mais")}</option>
        <option value="minor">{t("Menor de 18 anos · Bloquear localização")}</option>
      </select>
    </label>
    {policy.age === "minor" && <small className="profile-editor-wide">{t("Ao salvar, a região será apagada, o perfil ficará privado e o cartão sairá do ar. A cidade do perfil e os lugares marcados nas publicações ficarão ocultos para outras pessoas. Mensagens diretas ficam restritas a amigos mútuos aprovados, sem presença, recibos ou análise da conversa por IA. Só uma revisão poderá liberar a proteção.")}</small>}
    {form.showOnMap && <>
      <label className="profile-editor-wide">{t("Quem pode ver minha região")}
        <select value={policy.audience || "everyone"} onChange={e => edit({ audience: e.target.value })}>
          <option value="everyone">{t("Qualquer pessoa com conta")}</option><option value="friends">{t("Só amigos que sigo e que me seguem")}</option>
        </select>
      </label>
      {policy.age === "adult" && <label className="check profile-editor-wide">
        <input type="checkbox" checked={!!policy.marker} onChange={e => edit({ marker: e.target.checked })} />
        {t("Autorizar marcador da minha região e descoberta por cidade")}
      </label>}
      <label>{t("Início diário (UTC)")}
        <input type="time" value={policy.from || ""} onChange={e => edit({ from: e.target.value })} />
      </label>
      <label>{t("Fim diário (UTC)")}
        <input type="time" value={policy.to || ""} onChange={e => edit({ to: e.target.value })} />
      </label>
      <label className="profile-editor-wide">{t("Parar de compartilhar em (hora local)")}
        <input type="datetime-local" value={localTime(policy.until)} onChange={e =>
          edit({ until: e.target.value ? new Date(e.target.value).toISOString() : null })} />
      </label>
      {policy.until && Date.parse(policy.until) <= Date.now() &&
        <small className="profile-editor-wide">{t("Compartilhamento expirado. Atualize ou limpe a data para reativar.")}</small>}
    </>}
  </>;
}

export function FollowRequests({ user, onUser, onOpenProfile }) {
  const { t } = useLanguage();
  const [opened, setOpened] = useState(false);
  const [rows, setRows] = useState([]);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function update(action, viewer) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const base = "/me/follow-requests";
      if (action === "refresh") setRows(await api(base));
      else if (action === "send") {
        await api(base,{ method: "POST", body: JSON.stringify({ username }) });
        setUsername("");
        setNotice(<StatusLabel label="Se o perfil aceitar solicitações, receberá seu pedido." />);
      } else {
        const result = await api(`${base}/${encodeURIComponent(viewer)}`,{ method: "PATCH", body: JSON.stringify({ action }) });
        onUser(current => ({ ...current, followers: result.followers }));
        setRows(await api(base));
        setNotice(<StatusLabel label="Acesso atualizado." />);
      }
    } catch (error) { setNotice(requestNotice(error)); }
    finally { setBusy(false); }
  }
  return <div className="follow-requests">
    <button className="secondary" aria-expanded={opened} onClick={() => {
      if (!opened) update("refresh");
      setOpened(!opened);
    }}>{t("Solicitações para seguir")}</button>
    {opened && <section className="card">
      <form className="discover-city" onSubmit={event => { event.preventDefault(); update("send"); }}>
        <input value={username} aria-label={t("Usuário do perfil privado")} placeholder={t("@usuário de perfil privado")}
          onChange={event => setUsername(event.target.value)} maxLength={31} required />
        <button className="primary" disabled={busy}>{t("Pedir para seguir")}</button>
      </form>
      {!user.publicProfile && <>
        <h3>{t("Pedidos e acessos autorizados")}</h3>
        {!rows.length && !busy && <p>{t("Nenhum pedido ou acesso autorizado.")}</p>}
        {rows.map(row => <div className="access-row" key={row.id}>
          <strong>@{row.username}</strong>
          {row.approved
            ? <button className="secondary" disabled={busy} onClick={() => update("revoke",row.id)}>{t("Revogar")}</button>
            : <>
              <button className="primary" disabled={busy} onClick={() => update("approve",row.id)}>{t("Aceitar")}</button>
              <button className="secondary" disabled={busy} onClick={() => update("deny",row.id)}>{t("Recusar")}</button>
            </>}
        </div>)}
      </>}
      <button className="secondary" disabled={busy} onClick={() => update("refresh")}>{t("Atualizar lista")}</button>
      {notice && <p role="status">{notice}</p>}
    </section>}
  </div>;
}

export function Proof({ user, onUser }) {
  const { t } = useLanguage();
  const [consent, setConsent] = useState(false);
  const [ageConsent,setAgeConsent] = useState(false);
  const [proof,setProof] = useState("");
  const [url,setUrl] = useState("");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function submit(method) {
    if (busy) return;
    setMessage("");
    setBusy(true);
    try {
      const data = await api("/me/identity-proof", {
        method, body: method === "DELETE" ? undefined : JSON.stringify(method === "POST" ? { consent, ageConsent } : { proof }),
      });
      if (method === "POST") setUrl(data.url);
      else {
        setUrl("");
        setConsent(false);
        setAgeConsent(false);
        setProof("");
        if (data.protectedLocation) {
          onUser(current=>({...current, publicProfile:false, showOnMap:false, latitude:null, longitude:null,
            identity:{...current.identity, verified:true, card:false, location:data.protectedLocation}}));
          setMessage(<StatusLabel label="Nome verificado. A proteção para menores está ativa e o perfil está privado." />);
          return;
        }
        onUser(current => ({ ...current, identity: { ...current.identity, verified: data.verified } }));
        setMessage(<StatusLabel label={data.verified ? "Nome verificado por 90 dias." : "Verificação removida."} />);
      }
    } catch (error) { setMessage(requestNotice(error)); }
    finally { setBusy(false); }
  }
  return <details className="identity-proof">
    <summary>{t("Verificação de identidade")}</summary>
    <p>{t("O verificador externo valida o seu nome. O DataTree só recebe o comprovante assinado e não guarda documentos. Alterar seu nome cancela o selo.")}</p>
    {user.identity?.verified
      ? <button className="secondary" disabled={busy} onClick={() => submit("DELETE")}>{t("Remover verificação")}</button>
      : <>
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => {
          setConsent(event.target.checked); setAgeConsent(false); setUrl(""); setProof("");
        }} /> {t("Autorizo o uso de um código temporário pelo verificador.")}</label>
        {consent && <label><input type="checkbox" checked={ageConsent} disabled={busy} onChange={event=>{
          setAgeConsent(event.target.checked); setUrl(""); setProof("");
        }}/> {t("Também autorizo confirmar se tenho menos de 18 anos, sem enviar minha data de nascimento ao DataTree.")}</label>}
        {consent && ageConsent && <small>{t("Se o verificador indicar menos de 18 anos, o perfil ficará privado, o cartão sairá do ar e a localização será apagada. Remover o selo não desativa a proteção.")}</small>}
        <button className="secondary" disabled={!consent || busy} onClick={() => submit("POST")}>{t("Gerar código de verificação")}</button>
        {consent && url && <>
          <a href={url} target="_blank" rel="noopener noreferrer">{t("Validar nome em")} {new URL(url).hostname} ↗</a>
          <label>{t("Comprovante assinado (válido por 10 minutos)")}
            <input autoComplete="off" type="password" value={proof} maxLength={4096} onChange={e => setProof(e.target.value)} />
          </label>
          <button className="primary" disabled={busy || !proof} onClick={() => submit("PUT")}>{t("Confirmar verificação")}</button>
        </>}
      </>}
    {message && <p role="status">{message}</p>}
  </details>;
}
