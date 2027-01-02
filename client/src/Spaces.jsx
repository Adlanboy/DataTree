import { useSpaceLanguage } from "./space-english.js";
import React, { useEffect, useRef, useState } from "react";
import { api, downloadFile } from "./api.js";
import { refreshOnEvents } from "./live.js";
import { calendarFile, fields, groupKinds, entryKinds, formatDate, SpaceForm, CreatorPanel, ChannelPass, Marketplace, Ownership, spaceExtensions } from "./SpaceTools.jsx";
import SpaceExtensions from "./SpaceExtensions.jsx";
import SpaceLive from "./SpaceLive.jsx";
import "./spaces.css";

const base = "/spaces";
const home = "home";
const shop = ["product", "service"];
const visible = ["event", "job", ...shop];
const spacePath = (id) => "/?space=" + encodeURIComponent(id);

function Composer({ detail, restricted, origin, clear, sandbox, run, busy, onFlash }) {
  const { t } = useSpaceLanguage();
  const [kind, setKind] = useState(origin ? "task" : detail.kind === "store" ? "service" : "message");
  const [files, setFiles] = useState(null);
  const [attach, setAttach] = useState(false);
  const receipt = useRef(null);
  useEffect(() => {
    if (!(attach || kind === "product") || files) return;
    const controller = new AbortController();
    api("/files", { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) setFiles(rows);
    }).catch((error) => { if (!controller.signal.aborted) onFlash(error.message); });
    return () => controller.abort();
  }, [attach, kind, !!files]);
  const types = Object.entries(entryKinds).filter(([name]) => {
    if (restricted && detail.public && ["event","job"].includes(name)) return false;
    if (name === "premium") return sandbox && detail.creator && detail.kind === "channel";
    if (shop.includes(name)) return detail.kind === "store";
    return !origin || name === "task";
  });
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = fields(form);
    if (data.startsAt) data.startsAt = new Date(data.startsAt).toISOString();
    if (data.price) data.cents = Math.round(Number(data.price) * 100);
    if (data.options) data.options = data.options.split("\n").map((v) => v.trim()).filter(Boolean);
    if (origin) data.originId = origin.id;
    if (data.postId && data.postId.includes("?")) {
      try { data.postId = new URL(data.postId, window.location.href).searchParams.get("post"); }
      catch { data.postId = null; }
      if (!data.postId) return onFlash(t("Informe o link de uma publicação."));
    }
    // Retry of the same content uses the same key if the connection broke mid-send.
    if (!receipt.current && globalThis.crypto?.randomUUID) receipt.current = globalThis.crypto.randomUUID();
    data.requestKey = receipt.current;
    if (await run("/" + detail.id + "/entries", "POST", data)) {
      receipt.current = null;
      form.reset();
      setAttach(false);
      clear();
    }
  }
  return <form className="card sp-form" onSubmit={submit} onChange={() => { receipt.current = null; }}>
    <fieldset disabled={busy} className="sp-form">
      <label>{t("Publicar")}<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
        {types.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
      </select></label>
      {origin && <div className="sp-stack"><blockquote>{origin.text}</blockquote>
        <button type="button" className="secondary" onClick={clear}>{t("Cancelar tarefa")}</button></div>}
      <label>{t("Texto")}<textarea name="text" required maxLength={3000} rows={2} placeholder={t("Escreva para o espaço…")} /></label>
      {kind === "poll" && <label>{t("Opções, uma por linha")}<textarea name="options" required rows={3} maxLength={810} /></label>}
      {kind === "task" && <label>{t("Responsável")}<select name="assignee">
        <option value="">{t("Sem responsável")}</option>
        {detail.participants.map((p) => <option value={p.id} key={p.id}>@{p.username}</option>)}
      </select></label>}
      {["event", "task"].includes(kind) && <label>{t("Data e hora local")}<input name="startsAt" type="datetime-local" required={kind === "event"} /></label>}
      {shop.includes(kind) && <label>{t("Preço em reais")}<input name="price" type="number" step="0.01" min="0.01" max="1000000" required /></label>}
      {kind !== "product" && <label className="sp-check"><input type="checkbox" checked={attach}
        onChange={(e) => setAttach(e.target.checked)} />{t("Vincular arquivo, publicação ou vídeo")}</label>}
      {(attach || kind === "product") && <>
        <label>{t("Minha biblioteca")}<select name="fileId" required={kind === "product"}>
          <option value="">{files ? t("Escolher arquivo") : t("Carregando…")}</option>
          {files?.filter((file) => kind !== "product" || file.visibility === "private").map((file) =>
            <option value={file.id} key={file.id}>{file.name}</option>)}
        </select></label>
        {kind === "product" ? <label className="sp-check"><input required type="checkbox" name="license" />
          {t("Autorizo a entrega deste arquivo privado aos compradores de teste da loja. Remover o item revoga o acesso.")}</label>
          : <><label>{t("Link da publicação ou vídeo")}<input name="postId" maxLength={500} /></label>
            <small>{t("Os links e arquivos mantêm as permissões da origem.")}</small></>}
      </>}
      {detail.public && visible.includes(kind) && <label className="sp-check"><input required type="checkbox" name="sharePublicly" />
        {t("Divulgar este item também para quem ainda não participa do espaço")}</label>}
      <button className="primary">{kind === "message" ? t("Enviar ao grupo") : t("Publicar no espaço")}</button>
    </fieldset>
  </form>;
}

function Entry({ row, detail, user, run, busy, sandbox, onFlash, onOpenProfile, onMessage, onTask }) {
  const { t, locale } = useSpaceLanguage();
  const [remove, setRemove] = useState(false);
  const mine = user.id === row.author.id;
  const path = "/" + detail.id + "/entries/" + row.id;
  const action = (key, data) => run(path + "/" + key, "PUT", data);
  const closed = ["channel", "store"].includes(detail.kind) && !detail.mine;
  return <article className="card sp-stack">
    <header className="sp-row">
      {row.author.publicProfile ? <button className="sp-author" onClick={() => onOpenProfile(row.author)}>@{row.author.username}</button>
        : <b>@{row.author.username}</b>}
      <small>{t(entryKinds[row.kind])} · {formatDate(row.createdAt, locale)}</small>
    </header>
    {row.origin && <blockquote>{row.origin.text}</blockquote>}
    <p className="sp-body">{row.text}</p>
    {row.startsAt && <strong>{formatDate(row.startsAt, locale)}</strong>}
    {row.assignee && <small>{t("Responsável · @")}{row.assignee.username}</small>}
    {row.file && <button className="secondary" onClick={() => downloadFile(row.file).catch((error) => onFlash(error.message))}>
      {t("Baixar")} {row.file.name}</button>}
    {row.post && <a href={"/?post=" + encodeURIComponent(row.post.id)}>{t("Ver publicação ·")} {row.post.content}</a>}
    {row.results?.map(({ label, count }, i) => <button key={label} className="secondary sp-choice"
      aria-label={`${label} ${count}`} aria-pressed={row.choice === i} disabled={busy} onClick={() => action("vote", { choice: i })}>
      <span>{label}</span><b>{count}</b></button>)}
    {row.kind === "task" && <div className="sp-row">
      <strong>{row.done ? t("Concluída") : t("Em andamento")}</strong>
      {(mine || detail.mine || row.assignee?.id === user.id) && <button className="secondary" disabled={busy}
        onClick={() => action("task", { done: !row.done })}>{row.done ? t("Reabrir") : t("Concluir")}</button>}
    </div>}
    {shop.includes(row.kind) && <>
      <strong>{(row.cents / 100).toLocaleString(locale, { style: "currency", currency: "BRL" })}</strong>
      {row.reviews?.count > 0 && <small>{sandbox ? t("Testes") : t("Opiniões dos participantes")} · {row.reviews.average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} {t("de 5 (")}{row.reviews.count})</small>}
      {!row.available ? <small>{t("Item indisponível.")}</small> : sandbox && !mine && detail.member && !row.purchased &&
        <button className="secondary" disabled={busy} onClick={() => action("order")}>{t("Pedido de teste sem cobrança")}</button>}
      {detail.member && !mine && (!sandbox || row.purchased) && row.kind === "service" && <label>{sandbox ? t("Avaliar serviço de teste") : t("Avaliar serviço como participante")}
        <select disabled={busy} value={row.rating || ""} onChange={(event) => action("rating", { rating: Number(event.target.value) })}>
          <option value="" disabled>{t("Nota")}</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}
        </select></label>}
      {row.rating && <button className="secondary" disabled={busy} onClick={() => run(path + "/rating", "DELETE")}>{t("Retirar avaliação")}</button>}
    </>}
    <div className="sp-row">
      {spaceExtensions.filter((ext) => ext.Action && ext.enabled(detail, row)).map(({ id, Action }) => <Action key={id} row={row} />)}
      {row.kind === "message" && !closed && <button className="secondary" onClick={() => onTask(row)}>{t("Criar tarefa")}</button>}
      {!mine && ["job", "service", "product"].includes(row.kind) && <button className="secondary"
        onClick={() => onMessage(row.author)}>{t("Conversar")}</button>}
      {(mine || detail.mine) && (remove ? <>
        <button className="secondary" disabled={busy} onClick={() => run(path, "DELETE")}>{t("Confirmar remoção")}</button>
        <button className="secondary" onClick={() => setRemove(false)}>{t("Cancelar")}</button>
      </> : <button className="secondary" onClick={() => setRemove(true)}>{t("Remover")}</button>)}
    </div>
  </article>;
}

function Room(props) {
  const { t } = useSpaceLanguage();
  const { detail, run, busy, sandbox, onOpenProfile, onFlash, browse, filter, setFilter } = props;
  const [project, setProject] = useState(false);
  const [origin, setOrigin] = useState(null);
  const compose = useRef(null);
  const path = "/" + detail.id;
  const writable = detail.member && (detail.mine || !["channel", "store"].includes(detail.kind));
  return <div className="sp-stack">
    <section className="card sp-stack">
      <small>{t(groupKinds[detail.kind])} · {detail.public ? t("Público") : t("Privado")} {detail.city && "· " + detail.city}</small>
      <h2>{detail.name}</h2>
      <p>{detail.description}</p>
      <div className="sp-row">
        <a href={spacePath(detail.id)}>{t("Link do espaço")}</a>
        {detail.member ? !detail.mine && <button className="secondary" disabled={busy} onClick={async () => {
          if (await run(path + "/membership", "DELETE")) browse();
        }}>{t("Sair")}</button> : <>
          <button className="primary" disabled={busy} onClick={() => run(path + "/membership", "PUT")}>
            {detail.invited ? t("Aceitar convite") : t("Participar")}</button>
          {detail.invited && <button className="secondary" disabled={busy} onClick={async () => {
            if (await run(path + "/membership", "DELETE")) browse();
          }}>{t("Recusar")}</button>}
        </>}
      </div>
      {detail.creator && detail.kind === "channel" && <small>{t("Canal do programa de criadores")}</small>}
      {sandbox && detail.member && detail.creator && detail.kind === "channel" &&
        <ChannelPass detail={detail} run={run} busy={busy}/>}
      {detail.mine && <details><summary>{t("Editar perfil do espaço")}</summary>
        <SpaceForm restricted={props.restricted} initial={detail} busy={busy} onSave={(data) => run(path, "PATCH", data)} />
      </details>}
      {detail.member && <details><summary>{t("Participantes ·")} {detail.participants.length}</summary>
        {detail.mine && <form className="sp-form" onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await run(path + "/invite", "POST", fields(form))) form.reset();
        }}>
          <label>{t("Convidar por nome de usuário")}<input name="username" placeholder={t("@usuário")} required maxLength={80} /></label>
          <button className="secondary" disabled={busy}>{t("Enviar convite")}</button>
        </form>}
        {detail.participants.map((person) => <div className="sp-row" key={person.id}>
          {person.publicProfile ? <button className="sp-author" onClick={() => onOpenProfile(person)}>@{person.username}</button>
            : <b>@{person.username}</b>}
          {detail.mine && person.id !== detail.owner.id && <button className="secondary" disabled={busy}
            onClick={() => run(path + "/people/" + person.id, "DELETE")}>{t("Remover do espaço")}</button>}
        </div>)}
      </details>}
      <Ownership detail={detail} busy={busy} run={run} />
      {detail.mine && detail.kind === "group" && <>
        <button className="secondary" onClick={() => setProject(!project)}>{project ? t("Cancelar") : t("Criar projeto com o grupo")}</button>
        {project && <SpaceForm restricted={props.restricted} parent={detail.id} busy={busy} onSave={(data) => run("", "POST", data)} />}
      </>}
      <SpaceExtensions detail={detail} busy={busy} run={run} />
      {spaceExtensions.filter((ext) => ext.Panel && ext.enabled(detail)).map(({ id, Panel }) =>
        <details key={id + detail.repository}><summary>{t("Extensão · GitHub")}</summary>
          <Panel detail={detail} run={run} busy={busy} onFlash={onFlash} />
        </details>)}
    </section>
    {["group", "channel", "community", "team", "project"].includes(detail.kind) &&
      <SpaceLive key={detail.owner.id} detail={detail} onFlash={onFlash} refresh={props.refresh} />}
    {writable && <div ref={compose}><Composer {...props} origin={origin} clear={() => setOrigin(null)} key={origin?.id || ""} /></div>}
    <label>{t("Ver no espaço")}<select value={filter} onChange={(e) => setFilter(e.target.value)}>
      <option value="">{t("Todas as atividades")}</option>
      {Object.entries(entryKinds).filter(([id]) => {
        if (!detail.member && !visible.includes(id)) return false;
        if (shop.includes(id)) return detail.kind === "store";
        if (id === "premium") return sandbox && detail.kind === "channel";
        return true;
      }).map(([id, label]) => <option value={id} key={id}>{t(label)}</option>)}
    </select></label>
    {filter === "event" && detail.entries.length > 0 && detail.entries.every(row => row.kind === "event") &&
      <a href={calendarFile(detail.entries)} download="agenda.ics">{t("Exportar eventos desta página")}</a>}
    {detail.entries
      .map((row) => <Entry key={row.id} {...props} row={row} onTask={(source) => {
        setOrigin(source);
        compose.current?.scrollIntoView?.({ block: "center" });
      }} />)}
    {!detail.entries.length && <p role="status">{t("Nenhuma atividade para exibir.")}</p>}
    {detail.next && <button className="secondary" onClick={() => props.page(detail.next)}>{t(filter === "event" ? "Próximas datas" : "Mais antigas")}</button>}
    {props.before && <button className="secondary" onClick={() => props.page("")}>{t(filter === "event" ? "Primeiras datas" : "Voltar às recentes")}</button>}
  </div>;
}

export default function Spaces({ user, onOpenProfile, onMessage, onFlash, live, initialSpace }) {
  const { t } = useSpaceLanguage();
  const restricted = user.identity?.location?.age === "minor";
  const initial = ["new","account"].includes(initialSpace) || /^[0-9a-f-]{36}$/.test(initialSpace) ? initialSpace : home;
  const [view, setView] = useState(initial);
  const [account, setAccount] = useState(null);
  const [groups, setGroups] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("");
  const [before, setBefore] = useState("");
  const [query, setQuery] = useState("");
  const room = ![home, "new", "account", "catalog"].includes(view);
  function open(id, kind = "") {
    setDetail(null);
    setFilter(kind);
    setBefore("");
    setView(id);
  }
  useEffect(() => { open(initial); }, [initial]);
  useEffect(() => {
    const controller = new AbortController();
    api(base + (view === "account" ? "/account?passes=1" : "/account"), { signal: controller.signal }).then((response) => {
      if (!controller.signal.aborted) setAccount(response);
    }).catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [refresh, view]);
  useEffect(() => {
    setError("");
    if (!room && view !== home) return;
    const url = room ? base + "/" + encodeURIComponent(view) + "?" + new URLSearchParams({ kind: filter, before })
      : base + "?q=" + encodeURIComponent(query);
    return refreshOnEvents({
      target: live, type: "notifications", interval: room ? 12000 : 45000,
      load: async (signal) => {
        try {
          const result = await api(url, { signal });
          if (signal.aborted) return;
          if (room) setDetail(result); else setGroups(result);
          setError("");
        } catch (error) {
          if (signal.aborted) return;
          if (error.status === 404 || error.status === 403) setDetail(null);
          setError(error.message);
        }
      },
    });
  }, [view, refresh, before, query, filter, live]);
  async function run(path, method, data, receive) {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await api(base + path, { method, body: data && JSON.stringify(data) });
      if (receive) receive(result);
      if (path === "") open(result.id);
      if (path.endsWith("/entries") || path.endsWith("/subscription") ||
          (path.includes("/subscription/checkout/") && path.endsWith("/verify") && !result?.url)) {
        setFilter("");
        setBefore("");
        if (method === "DELETE") setDetail(current => current && {
          ...current, entries: current.entries.filter(row => row.kind !== "premium"),
          subscribedUntil: undefined, subscribedCents: undefined,
        });
      }
      const cancelled = method === "DELETE" && path.endsWith("/subscription");
      // The DELETE was acknowledged. Do not offer it again if reloading the panel fails.
      if (cancelled) setAccount(current => current?.passes ? {
        ...current, passes: {...current.passes, subscriptions: current.passes.subscriptions.filter(
          item => "/"+encodeURIComponent(item.id)+"/subscription" !== path
        )},
      } : current);
      setRefresh((n) => n + 1);
      onFlash(cancelled ? t("Assinatura de teste cancelada.") :
        path.endsWith("/invite") ? t("Convite enviado.") : t("Alterações salvas."));
      return true;
    } catch (error) { onFlash(error.message); return false; }
    finally { setBusy(false); }
  }
  return <section className="space-hub sp-stack">
    <h1>{t("Espaços")}</h1>
    <nav className="sp-row" aria-label={t("Área de colaboração")}>
      {[[home, t("Descobrir")], ["new", t("Criar")], ["catalog", t("Catálogo")], ["account", t("Meu painel")]].map(([id, label]) =>
        <button className={view === id ? "primary" : "secondary"} key={id} disabled={busy}
          onClick={() => open(id)} aria-pressed={view === id}>{label}</button>)}
    </nav>
    {error && <div role="alert">{error} <button className="secondary" onClick={() => { setBefore(""); setRefresh((n) => n + 1); }}>
      {t("Tentar novamente")}</button></div>}
    {view === "new" && <section className="card"><SpaceForm restricted={restricted} busy={busy} onSave={(data) => run("", "POST", data)} /></section>}
    {view === "catalog" && <Marketplace open={open} />}
    {view === "account" && account && <CreatorPanel {...{ account, user, busy, run, open }} />}
    {view === home && <>
      <form className="sp-row" onSubmit={(e) => { e.preventDefault(); setQuery(fields(e.currentTarget).search); }}>
        <input type="search" name="search" aria-label={t("Pesquisar espaços públicos")} defaultValue={query}
          placeholder={t("Nome, descrição ou cidade")} maxLength={100} />
        <button className="secondary">{t("Buscar")}</button>
      </form>
      {groups && <div className="sp-list">
        {groups.map((group) => <button key={group.id} className="card sp-stack" onClick={() => open(group.id)}>
          <small>{t(groupKinds[group.kind])} · {group.invited ? t("Convite") : group.member ? t("Participando") : t("Público")}</small>
          <strong>{group.name}</strong><span>{group.description}</span>
          <small>@{group.owner.username}{group.city && " · " + group.city}</small>
        </button>)}
        {!groups.length && <p>{t("Nenhum espaço encontrado. Você pode criar um grupo privado ou uma comunidade pública.")}</p>}
      </div>}
    </>}
    {room && detail && <Room key={detail.id} {...{ user, restricted, detail, busy, onOpenProfile, onMessage, onFlash, run, before, filter }}
      refresh={() => setRefresh((n) => n + 1)} sandbox={!!account?.sandbox} browse={() => open(home)} setFilter={(next) => { setFilter(next); setBefore(""); }}
      page={setBefore} />}
    {!error && ((view === home && !groups) || (room && !detail) || (view === "account" && !account))
      && <p role="status">{t("Carregando espaços…")}</p>}
  </section>;
}
