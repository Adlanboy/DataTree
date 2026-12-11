import React, { useEffect, useRef, useState } from "react";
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

export default function MapView({ user, onOpenProfile, onOpenSettings }) {
  const [result, setResult] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const current = useRef(null);
  const saved = Number.isFinite(user?.latitude) && Number.isFinite(user?.longitude);

  useEffect(() => () => current.current?.abort(), []);

  async function lookAround(device) {
    if (working) return;
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setResult(null);
    setError("");
    setWorking(true);
    try {
      const region = device ? await browserArea() : null;
      if (signal.aborted) return;
      const data = await api(device ? "/map/nearby" : "/map",
        device ? { method: "POST", body: JSON.stringify(region), signal } : { signal });
      if (signal.aborted) return;
      if (data.needsLocation) throw new Error("Você ainda não tem uma região salva no perfil.");
      setResult(data);
    } catch (failure) {
      if (!signal.aborted) setError(failure.message);
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  }

  return (
    <section className="nearby-page">
      <div className="page-title">
        <div><div className="eyebrow">DESCOBRIR</div><h1>Pessoas por perto</h1></div>
      </div>
      <div className="card nearby-intro">
        <div className="nearby-radar" aria-hidden="true"><span /><span /><span /></div>
        <div>
          <h2>Conheça gente da sua região</h2>
          <p>Veja só faixas aproximadas de distância. Aqui não tem pino nem endereço de ninguém.</p>
          <div className="nearby-actions">
            <button className="primary" disabled={working} onClick={() => lookAround(true)}>Usar localização uma vez</button>
            {saved && <button className="secondary" disabled={working} onClick={() => lookAround(false)}>Usar região salva</button>}
          </div>
          <p className="nearby-privacy">A localização usada nesta busca não é salva nem ativa a sua visibilidade.</p>
          {onOpenSettings && <button className="link nearby-settings" onClick={onOpenSettings}>Gerenciar minha visibilidade</button>}
        </div>
      </div>

      {working && <p className="empty" role="status">Procurando pessoas próximas…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!working && result && !result.people.length &&
        <p className="empty" role="status">Nenhum perfil participante apareceu a até 50 km desta região.</p>}
      {result?.people.length > 0 && (
        <p className="nearby-summary" role="status">
          {result.truncated ? "Mostrando os primeiros resultados." : `${result.people.length} ${result.people.length === 1 ? "perfil encontrado" : "perfis encontrados"}.`}
        </p>
      )}
      {result && bands.map(([distance, label]) => {
        const people = result.people.filter((person) => person.withinKm === distance);
        return people.length > 0 && (
          <section key={distance} className="nearby-band">
            <h2>{label} <small>aprox.</small></h2>
            <ul>
              {people.map((person) => (
                <li key={person.id}>
                  <button className="search-result" onClick={() => onOpenProfile?.(person)}>
                    <span className="search-result-icon" aria-hidden="true">{person.name.slice(0, 2).toUpperCase()}</span>
                    <span><strong>{person.name}</strong><small>@{person.username}{person.role ? ` · ${person.role}` : ""}</small></span>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
