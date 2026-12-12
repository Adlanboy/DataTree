import React, { useEffect, useState } from "react";
import { api } from "./api.js";
import { calendarFile, formatDate } from "./SpaceTools.jsx";

export default function LocalEvent({ event, onBack, onOpenProfile }) {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(`/spaces/${encodeURIComponent(event.spaceId)}/entries/${encodeURIComponent(event.id)}`,
      { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        if (result.kind === "event") setData(result);
        else setError("Evento indisponível.");
      }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  },[event]);
  return <article className="region-places card">
    <button className="secondary" onClick={onBack}>Voltar à região</button>
    <div className="eyebrow">EVENTO LOCAL</div>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Carregando evento…</p>}
    {data && <>
      <h1>{data.spaceName || event.city}</h1>
      <p>{data.text}</p>
      <time dateTime={data.startsAt}>{formatDate(data.startsAt)} · {data.city || event.city}</time>
      {data.author?.publicProfile && <button className="secondary" onClick={() => onOpenProfile(data.author)}>
        Organizado por @{data.author.username}
      </button>}
      <a href={calendarFile(data)} download="evento.ics">Salvar na agenda</a>
      <a href={`/?space=${encodeURIComponent(data.spaceId)}`}>Ver espaço do evento</a>
    </>}
  </article>;
}
