import React, { useEffect, useRef, useState } from "react";
import { api, downloadFile } from "./api.js";
import { refreshOnEvents } from "./live.js";
import { fields, groupKinds, entryKinds, formatDate, SpaceForm, CreatorPanel, Marketplace, Ownership, spaceExtensions } from "./SpaceTools.jsx";
import SpaceExtensions from "./SpaceExtensions.jsx";
import SpaceLive from "./SpaceLive.jsx";
import "./spaces.css";

const base = "/spaces";
const home = "home";
const shop = ["product", "service"];
const visible = ["event", "job", ...shop];
const spacePath = (id) => "/?space=" + encodeURIComponent(id);

function Composer({ detail, origin, clear, sandbox, run, busy, onFlash }) {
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
      if (!data.postId) return onFlash("Informe o link de uma publicação.");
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
      <label>Publicar<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
        {types.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {origin && <div className="sp-stack"><blockquote>{origin.text}</blockquote>
        <button type="button" className="secondary" onClick={clear}>Cancelar tarefa</button></div>}
      <label>Texto<textarea name="text" required maxLength={3000} rows={2} placeholder="Escreva para o espaço…" /></label>
      {kind === "poll" && <label>Opções, uma por linha<textarea name="options" required rows={3} maxLength={810} /></label>}
      {kind === "task" && <label>Responsável<select name="assignee">
        <option value="">Sem responsável</option>
        {detail.participants.map((p) => <option value={p.id} key={p.id}>@{p.username}</option>)}
      </select></label>}
      {["event", "task"].includes(kind) && <label>Data e hora local<input name="startsAt" type="datetime-local" required={kind === "event"} /></label>}
      {shop.includes(kind) && <label>Preço em reais<input name="price" type="number" step="0.01" min="0.01" max="1000000" required /></label>}
      {kind !== "product" && <label className="sp-check"><input type="checkbox" checked={attach}
        onChange={(e) => setAttach(e.target.checked)} />Vincular arquivo, publicação ou vídeo</label>}
      {(attach || kind === "product") && <>
        <label>Minha biblioteca<select name="fileId" required={kind === "product"}>
          <option value="">{files ? "Escolher arquivo" : "Carregando…"}</option>
          {files?.filter((file) => kind !== "product" || file.visibility === "private").map((file) =>
            <option value={file.id} key={file.id}>{file.name}</option>)}
        </select></label>
        {kind === "product" ? <label className="sp-check"><input required type="checkbox" name="license" />
          Autorizo a entrega deste arquivo privado aos compradores de teste da loja. Remover o item revoga o acesso.</label>
          : <><label>Link da publicação ou vídeo<input name="postId" maxLength={500} /></label>
            <small>Os links e arquivos mantêm as permissões da origem.</small></>}
      </>}
      {detail.public && visible.includes(kind) && <label className="sp-check"><input required type="checkbox" name="sharePublicly" />
        Divulgar este item também para quem ainda não participa do espaço</label>}
      <button className="primary">{kind === "message" ? "Enviar ao grupo" : "Publicar no espaço"}</button>
    </fieldset>
  </form>;
}

function Entry({ row, detail, user, run, busy, sandbox, onFlash, onOpenProfile, onMessage, onTask }) {
  const [remove, setRemove] = useState(false);
  const mine = user.id === row.author.id;
  const path = "/" + detail.id + "/entries/" + row.id;
  const action = (key, data) => run(path + "/" + key, "PUT", data);
  const closed = ["channel", "store"].includes(detail.kind) && !detail.mine;
  return <article className="card sp-stack">
    <header className="sp-row">
      {row.author.publicProfile ? <button className="sp-author" onClick={() => onOpenProfile(row.author)}>@{row.author.username}</button>
        : <b>@{row.author.username}</b>}
      <small>{entryKinds[row.kind]} · {formatDate(row.createdAt)}</small>
    </header>
    {row.origin && <blockquote>{row.origin.text}</blockquote>}
    <p className="sp-body">{row.text}</p>
    {row.startsAt && <strong>{formatDate(row.startsAt)}</strong>}
    {row.assignee && <small>Responsável · @{row.assignee.username}</small>}
    {row.file && <button className="secondary" onClick={() => downloadFile(row.file).catch((error) => onFlash(error.message))}>
      Baixar {row.file.name}</button>}
    {row.post && <a href={"/?post=" + encodeURIComponent(row.post.id)}>Ver publicação · {row.post.content}</a>}
    {row.results?.map(({ label, count }, i) => <button key={label} className="secondary sp-choice"
      aria-pressed={row.choice === i} disabled={busy} onClick={() => action("vote", { choice: i })}>
      <span>{label}</span><b>{count}</b></button>)}
    {row.kind === "task" && <div className="sp-row">
      <strong>{row.done ? "Concluída" : "Em andamento"}</strong>
      {(mine || detail.mine || row.assignee?.id === user.id) && <button className="secondary" disabled={busy}
        onClick={() => action("task", { done: !row.done })}>{row.done ? "Reabrir" : "Concluir"}</button>}
    </div>}
    {shop.includes(row.kind) && <>
      <strong>{(row.cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</strong>
      {row.reviews?.count > 0 && <small>{sandbox ? "Testes" : "Opiniões dos participantes"} · {row.reviews.average.toFixed(1)} de 5 ({row.reviews.count})</small>}
      {!row.available ? <small>Item indisponível.</small> : sandbox && !mine && detail.member && !row.purchased &&
        <button className="secondary" disabled={busy} onClick={() => action("order")}>Pedido de teste sem cobrança</button>}
      {detail.member && !mine && (!sandbox || row.purchased) && row.kind === "service" && <label>{sandbox ? "Avaliar serviço de teste" : "Avaliar serviço como participante"}
        <select disabled={busy} value={row.rating || ""} onChange={(event) => action("rating", { rating: Number(event.target.value) })}>
          <option value="" disabled>Nota</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}
        </select></label>}
      {row.rating && <button className="secondary" disabled={busy} onClick={() => run(path + "/rating", "DELETE")}>Retirar avaliação</button>}
    </>}
    <div className="sp-row">
      {spaceExtensions.filter((ext) => ext.Action && ext.enabled(detail, row)).map(({ id, Action }) => <Action key={id} row={row} />)}
      {row.kind === "message" && !closed && <button className="secondary" onClick={() => onTask(row)}>Criar tarefa</button>}
      {!mine && ["job", "service", "product"].includes(row.kind) && <button className="secondary"
        onClick={() => onMessage(row.author)}>Conversar</button>}
      {(mine || detail.mine) && (remove ? <>
        <button className="secondary" disabled={busy} onClick={() => run(path, "DELETE")}>Confirmar remoção</button>
        <button className="secondary" onClick={() => setRemove(false)}>Cancelar</button>
      </> : <button className="secondary" onClick={() => setRemove(true)}>Remover</button>)}
    </div>
  </article>;
}

function Room(props) {
  const { detail, run, busy, sandbox, onOpenProfile, onFlash, browse, filter, setFilter } = props;
  const [project, setProject] = useState(false);
  const [origin, setOrigin] = useState(null);
  const compose = useRef(null);
  const path = "/" + detail.id;
  const writable = detail.member && (detail.mine || !["channel", "store"].includes(detail.kind));
  return <div className="sp-stack">
    <section className="card sp-stack">
      <small>{groupKinds[detail.kind]} · {detail.public ? "Público" : "Privado"} {detail.city && "· " + detail.city}</small>
      <h2>{detail.name}</h2>
      <p>{detail.description}</p>
      <div className="sp-row">
        <a href={spacePath(detail.id)}>Link do espaço</a>
        {detail.member ? !detail.mine && <button className="secondary" disabled={busy} onClick={async () => {
          if (await run(path + "/membership", "DELETE")) browse();
        }}>Sair</button> : <>
          <button className="primary" disabled={busy} onClick={() => run(path + "/membership", "PUT")}>
            {detail.invited ? "Aceitar convite" : "Participar"}</button>
          {detail.invited && <button className="secondary" disabled={busy} onClick={async () => {
            if (await run(path + "/membership", "DELETE")) browse();
          }}>Recusar</button>}
        </>}
      </div>
      {detail.creator && detail.kind === "channel" && <small>Canal do programa de criadores</small>}
      {detail.creator && detail.kind === "channel" && sandbox && detail.member && !detail.mine &&
        <button className="secondary" disabled={busy} onClick={() =>
          run(path + "/subscription", detail.subscribedUntil ? "DELETE" : "PUT")}>
          {detail.subscribedUntil ? "Cancelar assinatura de teste · até " + formatDate(detail.subscribedUntil) : "Assinar por 30 dias sem cobrança · teste"}
        </button>}
      {detail.mine && <details><summary>Editar perfil do espaço</summary>
        <SpaceForm initial={detail} busy={busy} onSave={(data) => run(path, "PATCH", data)} />
      </details>}
      {detail.member && <details><summary>Participantes · {detail.participants.length}</summary>
        {detail.mine && <form className="sp-form" onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await run(path + "/invite", "POST", fields(form))) form.reset();
        }}>
          <label>Convidar por nome de usuário<input name="username" placeholder="@usuário" required maxLength={80} /></label>
          <button className="secondary" disabled={busy}>Enviar convite</button>
        </form>}
        {detail.participants.map((person) => <div className="sp-row" key={person.id}>
          {person.publicProfile ? <button className="sp-author" onClick={() => onOpenProfile(person)}>@{person.username}</button>
            : <b>@{person.username}</b>}
          {detail.mine && person.id !== detail.owner.id && <button className="secondary" disabled={busy}
            onClick={() => run(path + "/people/" + person.id, "DELETE")}>Remover do espaço</button>}
        </div>)}
      </details>}
      <Ownership detail={detail} busy={busy} run={run} />
      {detail.mine && detail.kind === "group" && <>
        <button className="secondary" onClick={() => setProject(!project)}>{project ? "Cancelar" : "Criar projeto com o grupo"}</button>
        {project && <SpaceForm parent={detail.id} busy={busy} onSave={(data) => run("", "POST", data)} />}
      </>}
      <SpaceExtensions detail={detail} busy={busy} run={run} />
      {spaceExtensions.filter((ext) => ext.Panel && ext.enabled(detail)).map(({ id, Panel }) =>
        <details key={id + detail.repository}><summary>Extensão · GitHub</summary>
          <Panel detail={detail} run={run} busy={busy} onFlash={onFlash} />
        </details>)}
    </section>
    {["group", "channel", "community", "team", "project"].includes(detail.kind) &&
      <SpaceLive key={detail.owner.id} detail={detail} onFlash={onFlash} refresh={props.refresh} />}
    {writable && <div ref={compose}><Composer {...props} origin={origin} clear={() => setOrigin(null)} key={origin?.id || ""} /></div>}
    <label>Ver no espaço<select value={filter} onChange={(e) => setFilter(e.target.value)}>
      <option value="">Todas as atividades</option>
      {Object.entries(entryKinds).filter(([id]) => {
        if (!detail.member && !visible.includes(id)) return false;
        if (shop.includes(id)) return detail.kind === "store";
        if (id === "premium") return sandbox && detail.kind === "channel";
        return true;
      }).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
    </select></label>
    {(filter === "event" ? [...detail.entries].sort((a, b) => (a.startsAt || "").localeCompare(b.startsAt || "")) : detail.entries)
      .map((row) => <Entry key={row.id} {...props} row={row} onTask={(source) => {
        setOrigin(source);
        compose.current?.scrollIntoView?.({ block: "center" });
      }} />)}
    {!detail.entries.length && <p role="status">Nenhuma atividade para exibir.</p>}
    {detail.next && <button className="secondary" onClick={() => props.page(detail.next)}>Mais antigas</button>}
    {props.before && <button className="secondary" onClick={() => props.page("")}>Voltar às recentes</button>}
  </div>;
}

export default function Spaces({ user, onOpenProfile, onMessage, onFlash, live, initialSpace }) {
  const initial = initialSpace === "new" || /^[0-9a-f-]{36}$/.test(initialSpace) ? initialSpace : home;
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
    api(base + "/account", { signal: controller.signal }).then((response) => {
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
  async function run(path, method, data) {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await api(base + path, { method, body: data && JSON.stringify(data) });
      if (path === "") open(result.id);
      if (path.endsWith("/entries")) { setFilter(""); setBefore(""); }
      setRefresh((n) => n + 1);
      onFlash(path.endsWith("/invite") ? "Convite enviado." : "Alterações salvas.");
      return true;
    } catch (error) { onFlash(error.message); return false; }
    finally { setBusy(false); }
  }
  return <section className="space-hub sp-stack">
    <h1>Espaços</h1>
    <nav className="sp-row" aria-label="Área de colaboração">
      {[[home, "Descobrir"], ["new", "Criar"], ["catalog", "Catálogo"], ["account", "Meu painel"]].map(([id, label]) =>
        <button className={view === id ? "primary" : "secondary"} key={id} disabled={busy}
          onClick={() => open(id)} aria-pressed={view === id}>{label}</button>)}
    </nav>
    {error && <div role="alert">{error} <button className="secondary" onClick={() => { setBefore(""); setRefresh((n) => n + 1); }}>
      Tentar novamente</button></div>}
    {view === "new" && <section className="card"><SpaceForm busy={busy} onSave={(data) => run("", "POST", data)} /></section>}
    {view === "catalog" && <Marketplace open={open} />}
    {view === "account" && account && <CreatorPanel {...{ account, user, busy, run }} />}
    {view === home && <>
      <form className="sp-row" onSubmit={(e) => { e.preventDefault(); setQuery(fields(e.currentTarget).search); }}>
        <input type="search" name="search" aria-label="Pesquisar espaços públicos" defaultValue={query}
          placeholder="Nome, descrição ou cidade" maxLength={100} />
        <button className="secondary">Buscar</button>
      </form>
      {groups && <div className="sp-list">
        {groups.map((group) => <button key={group.id} className="card sp-stack" onClick={() => open(group.id)}>
          <small>{groupKinds[group.kind]} · {group.invited ? "Convite" : group.member ? "Participando" : "Público"}</small>
          <strong>{group.name}</strong><span>{group.description}</span>
          <small>@{group.owner.username}{group.city && " · " + group.city}</small>
        </button>)}
        {!groups.length && <p>Nenhum espaço encontrado. Você pode criar um grupo privado ou uma comunidade pública.</p>}
      </div>}
    </>}
    {room && detail && <Room key={detail.id} {...{ user, detail, busy, onOpenProfile, onMessage, onFlash, run, before, filter }}
      refresh={() => setRefresh((n) => n + 1)} sandbox={!!account?.sandbox} browse={() => open(home)} setFilter={(next) => { setFilter(next); setBefore(""); }}
      page={setBefore} />}
    {!error && ((view === home && !groups) || (room && !detail) || (view === "account" && !account))
      && <p role="status">Carregando espaços…</p>}
  </section>;
}
