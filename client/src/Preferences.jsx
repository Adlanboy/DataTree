import React, { useEffect, useState } from "react";
import { House, Film, Compass, Folder, MessageCircle, MapPinned, UserRound, ContactRound, Bookmark, Flag, UsersRound, Sparkles, Settings, LogOut, Ellipsis, Bell, Search } from "lucide-react";
import { token } from "./api.js";
import "./system.css";

const icons={feed:House,videos:Film,explore:Compass,files:Folder,messages:MessageCircle,map:MapPinned,profile:UserRound,card:ContactRound,saved:Bookmark,moderation:Flag,spaces:UsersRound,assistant:Sparkles,settings:Settings,logout:LogOut,more:Ellipsis,notifications:Bell,search:Search};
export function Glyph({name}) {
  const Icon=icons[name];
  return Icon && <Icon size={19} strokeWidth={1.8} aria-hidden="true" />;
}

function read(storage,key,defaultValue) {
  try {return JSON.parse(storage.getItem(key))??defaultValue;} catch {return defaultValue;}
}
export function useAppearance(userId) {
  const key="datatree_preferences_"+userId;
  const [prefs,change]=useState(()=>read(localStorage,key,{font:100,shortcut:"explore"}));
  useEffect(()=>{
    const node=document.documentElement;
    localStorage.setItem(key,JSON.stringify(prefs));
    node.style.setProperty("--type-size", String(Number(prefs.font)/100));
    node.dataset.compact=String(!!prefs.compact);
    return ()=>{node.style.removeProperty("--type-size");delete node.dataset.compact;};
  },[prefs,key]);
  return [prefs,update=>change(prev=>({...prev,...update}))];
}

const accountsKey="datatree_other_sessions";
export function AccountList({user}) {
  const [saved,setSaved]=useState(()=>read(window.sessionStorage,accountsKey,[]).filter(item=>item.id!==user?.id));
  function switchTo(to) {
    const rest=saved.filter(item=>item.id!==to?.id);
    if (user && token()) rest.push({id:user.id,username:user.username,token:token()});
    window.sessionStorage.setItem(accountsKey,JSON.stringify(rest));
    if (to) localStorage.setItem("datatree_token",to.token);
    else localStorage.removeItem("datatree_token");
    window.location.replace("/");
  }
  function forget(item) {
    const rest=saved.filter(r=>r.id!==item.id);
    window.sessionStorage.setItem(accountsKey,JSON.stringify(rest));
    setSaved(rest);
    void fetch("/api/me/security/sessions/current",{method:"DELETE",headers:{Authorization:"Bearer "+item.token}}).catch(()=>{});
  }
  if (!user && !saved.length) return null;
  return <details className="security-panel">
    <summary>Alternar contas</summary>
    <p>Ao alternar, a sessão anterior fica disponível nesta aba até ela ser fechada. Evite em dispositivos compartilhados.</p>
    {saved.map(item=><div key={item.id}>
      <button className="secondary" onClick={()=>switchTo(item)}>Entrar como @{item.username}</button>
      <button className="link" onClick={()=>forget(item)}>Esquecer @{item.username}</button>
    </div>)}
    {user && saved.length<4 && <button className="secondary" onClick={()=>switchTo(null)}>Adicionar outra conta</button>}
  </details>;
}
export function Preferences({state,user}) {
  const [prefs,change]=state;
  return <div className="security-panel">
    <label>Tamanho do texto · {prefs.font}%
      <input type="range" min="90" max="140" step="10" value={prefs.font} onChange={e=>change({font:Number(e.target.value)})}/>
    </label>
    <label className="check"><input type="checkbox" checked={!!prefs.compact} onChange={e=>change({compact:e.target.checked})}/>Modo compacto no computador</label>
    <label>Atalho na barra do celular
      <select value={prefs.shortcut} onChange={e=>change({shortcut:e.target.value})}>
        {Object.entries({explore:"Explorar",files:"Arquivos",map:"Mapa",spaces:"Espaços",assistant:"ROOT AI",profile:"Meu perfil"}).map(([id,title])=><option key={id} value={id}>{title}</option>)}
      </select>
    </label>
    <p>Use Ctrl ou ⌘ + K para pesquisar, Alt + M para mensagens e Alt + F para o feed.</p>
    <AccountList user={user}/>
  </div>;
}

export function RecentSearches({user,query,choose}) {
  const key="datatree_recent_"+user.id;
  const [recent,setRecent]=useState(()=>read(window.sessionStorage,key,[]));
  useEffect(()=>{
    const value=query.trim();
    if (value.length<2) return;
    const timer=setTimeout(()=>setRecent(prev=>[value,...prev.filter(x=>x!==value)].slice(0,8)),900);
    return ()=>clearTimeout(timer);
  },[query]);
  useEffect(()=>window.sessionStorage.setItem(key,JSON.stringify(recent)),[key,recent]);
  return !query && recent.length>0 ? <section className="settings card">
    <h2>Buscas nesta aba</h2>
    {recent.map(text=><button key={text} className="secondary" onClick={()=>choose(text)}>{text}</button>)}
    <button className="link" onClick={()=>setRecent([])}>Limpar histórico</button>
  </section>:null;
}
