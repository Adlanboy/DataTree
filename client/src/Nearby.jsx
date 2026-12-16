import React, { useEffect, useRef, useState } from "react";
import LocalEvent from "./LocalEvent.jsx";
import { api } from "./api.js";

const bands = [
  [5, "Até 5 km"],
  [15, "De 5 a 15 km"],
  [50, "De 15 a 50 km"],
];

export function browserArea() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error("A localização do aparelho exige HTTPS ou acesso por localhost."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: Math.round(coords.latitude * 20) / 20,
        longitude: Math.round(coords.longitude * 20) / 20,
      }),
      (error) => reject(new Error(error.code === 1
        ? "Permissão de localização não concedida. Você pode usar uma região salva."
        : "Não deu pra localizar o aparelho. Tente novamente ou use uma região salva.")),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 },
    );
  });
}

const RegionMap = React.lazy(() => import("./RegionMap.jsx"));
const clearFilters = { distance: 50, role: "", interest: "", business: false, common: false };
const nearbyKinds = { community: "Comunidade", group: "Grupo", project: "Projeto", channel: "Canal",
  team: "Equipe", store: "Loja", event: "Evento", job: "Vaga" };
const fold = term => term.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

class MapFallback extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  render() {
    return this.state.error ? <p role="status">Mapa indisponível. Consulte a lista abaixo.</p> : this.props.children;
  }
}

export default function MapView({ user, onOpenProfile, onOpenSettings, onMessage }) {
  const [result, setResult] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [event, setEvent] = useState(null);
  const [city, setCity] = useState("");
  const [filters, setFilters] = useState(clearFilters);
  const [loadMap, setLoadMap] = useState(false);
  const current = useRef(null);
  const saved = Number.isFinite(user?.latitude) && Number.isFinite(user?.longitude);
  const people = React.useMemo(() => result?.people.filter(person =>
    (!person.withinKm || person.withinKm <= filters.distance) &&
    fold(person.role || "").includes(fold(filters.role)) &&
    fold(person.interests || "").includes(fold(filters.interest)) &&
    (!filters.business || person.kind === "business") &&
    (!filters.common || person.common > 0)
  ) || [], [result,filters]);

  const closeSearch = React.useCallback(() => {
    current.current?.abort();
    current.current = null;
    setWorking(false);
    setResult(null);
    setLoadMap(false);
    setEvent(null);
  },[]);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    if (user?.identity?.location?.age === "minor") closeSearch();
  },[user?.identity?.location?.age,closeSearch]);
  useEffect(() => {
    if (!result && !working) return;
    function expire() {
      closeSearch();
      setError("Busca encerrada por privacidade. Faça uma nova consulta para atualizar.");
    }
    const timer = window.setTimeout(expire, 60000);
    window.addEventListener("pagehide",expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide",expire);
    };
  },[result,working,closeSearch]);

  async function lookAround(mode) {
    if (working) return;
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setResult(null);
    setLoadMap(false);
    setFilters(clearFilters);
    setError("");
    setWorking(true);
    try {
      const query = mode === "city" ? { city: city.trim() } : mode === "device" ? await browserArea() :
        { latitude: Math.round(user.latitude * 20) / 20, longitude: Math.round(user.longitude * 20) / 20 };
      if (signal.aborted) return;
      const [data, spaces] = await Promise.all([
        api("/map/discover", { method: "POST", body: JSON.stringify(query), signal }),
        query.city ? api(`/spaces/local?city=${encodeURIComponent(query.city)}`, { signal }).catch(() => null) : [],
      ]);
      if (signal.aborted) return;
      if (data.needsLocation) throw new Error("Você ainda não tem uma região salva no perfil.");
      setResult({ ...data, spaces, city: query.city });
    } catch (failure) {
      if (!signal.aborted) setError(failure.message);
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  }
  const change = patch => setFilters(previous => ({ ...previous, ...patch }));

  if (user?.identity?.location?.age === "minor")
    return <p className="empty">Descoberta por localização desativada para menores.</p>;
  if (event) return <LocalEvent event={event} onBack={() => setEvent(null)} onOpenProfile={onOpenProfile} />;
  return (
    <section className="nearby-page">
      <div className="page-title">
        <div><div className="eyebrow">DESCOBRIR</div><h1>Pessoas por perto</h1></div>
      </div>
      <div className="card nearby-intro">
        <div className="nearby-radar" aria-hidden="true"><span /><span /><span /></div>
        <div>
          <h2>Conheça gente da sua região</h2>
          <p>Consulte distâncias aproximadas ou procure lugares, eventos e comunidades por cidade.</p>
          <div className="nearby-actions">
            <button className="primary" disabled={working} onClick={() => lookAround("device")}>Usar localização uma vez</button>
            {saved && <button className="secondary" disabled={working} onClick={() => lookAround("saved")}>Usar região salva</button>}
          </div>
          <form className="discover-city" onSubmit={event => { event.preventDefault(); lookAround("city"); }}>
            <input aria-label="Cidade ou região" value={city} placeholder="Cidade ou região" required minLength={2} maxLength={100}
              onChange={event => setCity(event.target.value)} />
            <button className="secondary" disabled={working || city.trim().length < 2}>Buscar na cidade</button>
          </form>
          <p className="nearby-privacy">A localização usada nesta busca não é salva nem ativa a sua visibilidade.</p>
          {onOpenSettings && <button className="link nearby-settings" onClick={onOpenSettings}>Gerenciar minha visibilidade</button>}
        </div>
      </div>

      {working && <div className="empty">
        <p role="status">Procurando pessoas próximas…</p>
        <button className="secondary" onClick={closeSearch}>Cancelar consulta</button>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {result && <>
        <h2>{result.city ? `Em ${result.city}` : "Até 50 km da região"}</h2>
        <section className="card region-controls" aria-label="Filtros do mapa">
          <div className="profile-editor-fields">
            <label>Profissão<input value={filters.role} onChange={e => change({ role: e.target.value })} /></label>
            <label>Interesse<input value={filters.interest} onChange={e => change({ interest: e.target.value })} /></label>
            {!result.city && <label>Raio aproximado
              <select value={filters.distance} onChange={e => change({ distance: Number(e.target.value) })}>
                {bands.map(([km]) => <option key={km} value={km}>Até {km} km</option>)}
              </select>
            </label>}
            <label className="check"><input type="checkbox" checked={filters.business} onChange={e => change({ business: e.target.checked })} />Estabelecimentos</label>
            <label className="check"><input type="checkbox" checked={filters.common} onChange={e => change({ common: e.target.checked })} />Interesses em comum</label>
          </div>
          {result.region && (loadMap
            ? <MapFallback><React.Suspense fallback={<p role="status">Abrindo mapa…</p>}>
                <RegionMap people={people} region={result.region} onOpenProfile={onOpenProfile} />
              </React.Suspense></MapFallback>
            : <div>
                <p>Ao abrir o mapa, o provedor de mapas recebe seu IP, o domínio do app e a área visualizada.</p>
                <button className="secondary" onClick={() => setLoadMap(true)}>Abrir mapa da região</button>
              </div>)}
          <button className="secondary" onClick={closeSearch}>Encerrar consulta</button>
        </section>
        {result.spaces === null && <p role="status">Não foi possível consultar eventos e comunidades.</p>}
        {!!result.spaces?.length && <section className="region-places card"><h2>Na comunidade</h2>
          {result.spaces.map(space => <div key={space.id}><a href={`/?space=${encodeURIComponent(space.spaceId)}`}>
            {nearbyKinds[space.kind]} · {space.name} {space.startsAt && <time>{new Date(space.startsAt).toLocaleString("pt-BR")}</time>}
          </a>
          {space.kind === "event" && <button className="secondary" onClick={() => setEvent(space)}>Detalhes do evento</button>}
          {space.kind === "job" && <button className="secondary" onClick={() => setEvent(space)}>Detalhes da vaga</button>}
          </div>)}
        </section>}
        {!!result.places?.length && <section className="region-places card"><h2>Publicações da região</h2>
          {result.places.map(post => <a key={post.id} href={`/?post=${encodeURIComponent(post.id)}`}>{post.place} · @{post.username}</a>)}
        </section>}
        <p className="nearby-summary" role="status">
          {people.length === 0 ? "Nenhum perfil encontrado com estes filtros." :
            `${people.length} ${people.length === 1 ? "perfil encontrado" : "perfis encontrados"}.`}
          {result.truncated && " Filtros aplicados aos primeiros resultados."}
        </p>
      </>}
      {result && (result.city ? [[null,"Perfis na região"]] : bands).map(([distance, label]) => {
        const rows = people.filter(person => person.withinKm === distance);
        return rows.length > 0 && (
          <section key={label} className="nearby-band">
            <h2>{label} {distance && <small>aprox.</small>}</h2>
            <ul>
              {rows.map(person => (
                <li className="region-contact" key={person.id}>
                  <button className="search-result" onClick={() => onOpenProfile?.(person)}>
                    <span className="search-result-icon" aria-hidden="true">{person.name.slice(0, 2).toUpperCase()}</span>
                    <span><strong>{person.name}</strong><small>@{person.username}{person.role ? ` · ${person.role}` : ""}</small>
                      {person.common > 0 && <small>Interesses em comum · {person.common}</small>}</span>
                    <span aria-hidden="true">›</span>
                  </button>
                  {onMessage && <button className="secondary" aria-label={`Conversar com ${person.name}`} onClick={() => onMessage(person)}>Conversar</button>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
