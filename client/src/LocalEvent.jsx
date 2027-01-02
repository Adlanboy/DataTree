import {useLanguage} from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";
import { calendarFile, formatDate } from "./SpaceTools.jsx";

export default function LocalEvent({ event, onBack, onOpenProfile }) {
  const {t,locale}=useLanguage();
  const job = event.kind === "job";
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  useEffect(() => {
    const unavailable = job ? "Vaga indisponível." : "Evento indisponível.";
    setData(null);
    setError("");
    const controller = new AbortController();
    api(`/spaces/${encodeURIComponent(event.spaceId)}/entries/${encodeURIComponent(event.id)}`,
      { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        if (result.kind === event.kind) setData(result);
        else setError(unavailable);
      }
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if ([403,404,410].includes(reason.status)) setError(unavailable);
      else if (reason.status === 429) setError("Muitas buscas seguidas. Aguarde um minuto.");
      else setError(reason instanceof TypeError ? "Rede indisponível" : "Não foi possível carregar os detalhes. Tente novamente.");
    });
    return () => controller.abort();
  },[event,job]);
  return <article className="region-places card">
    <button className="secondary" onClick={onBack}>{t("Voltar à região")}</button>
    <div className="eyebrow">{t(job ? "VAGA LOCAL" : "EVENTO LOCAL")}</div>
    {error && <p role="alert">{t(error)}</p>}
    {!data && !error && <p role="status">{t(job ? "Carregando vaga…" : "Carregando evento…")}</p>}
    {data && <>
      <h1>{data.spaceName || event.city}</h1>
      <p>{data.text}</p>
      {job ? <p>{data.city || event.city}</p> : <time dateTime={data.startsAt}>{formatDate(data.startsAt,locale)} · {data.city || event.city}</time>}
      {data.author?.publicProfile && <button className="secondary" onClick={() => onOpenProfile(data.author)}>
        {t(job ? "Anunciada por" : "Organizado por")} @{data.author.username}
      </button>}
      {!job && <a href={calendarFile(data)} download={locale === "en" ? "event.ics" : "evento.ics"}>{t("Salvar na agenda")}</a>}
      <a href={`/?space=${encodeURIComponent(data.spaceId)}`}>{t(job ? "Ver espaço da vaga" : "Ver espaço do evento")}</a>
    </>}
  </article>;
}
