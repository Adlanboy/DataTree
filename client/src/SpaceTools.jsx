import React, { useState } from "react";
import { api } from "./api.js";

export function fields(form) {
  return Object.fromEntries(Array.from(form.elements)
    .filter((element) => element.name && !element.disabled)
    .map((e) => [e.name, e.type === "checkbox" ? e.checked : e.value.trim()]));
}

export const groupKinds = {
  group: "Grupo", community: "Comunidade", channel: "Canal", team: "Equipe",
  project: "Projeto", store: "Loja",
};
export const entryKinds = {
  message: "Mensagem", poll: "Enquete", task: "Tarefa", event: "Evento",
  job: "Oportunidade", product: "Produto digital", service: "Serviço", premium: "Para assinantes",
};
export const formatDate = (value) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function SpaceForm({ initial, parent, onSave, busy }) {
  const [published, setPublished] = useState(initial?.public || false);
  return <form className="sp-form" onSubmit={(event) => {
    event.preventDefault();
    onSave({ ...fields(event.currentTarget), parent, public: published });
  }}>
    {!initial && <label>Formato<select name="kind" defaultValue={parent ? "project" : "group"}>
      {Object.entries(groupKinds).filter(([id]) => !parent || id === "project")
        .map(([id, title]) => <option value={id} key={id}>{title}</option>)}
    </select></label>}
    <label>Nome<input name="name" required maxLength={100} defaultValue={initial?.name} /></label>
    <label>Descrição<textarea name="description" rows={3} maxLength={800} defaultValue={initial?.description} /></label>
    <label>Cidade ou região<input name="city" maxLength={80} defaultValue={initial?.city} /></label>
    {parent ? <small>As pessoas do grupo que aceitam mensagens receberão convites. O projeto será privado.</small>
      : (!initial || initial.public) && <label className="sp-check"><input type="checkbox" checked={published}
        onChange={(event) => setPublished(event.target.checked)} />Público para a comunidade DataTree</label>}
    {published && <>
      <small>Qualquer pessoa cadastrada pode entrar. A cidade, as vagas, os eventos e o catálogo ficam visíveis na busca.</small>
      <label className="sp-check"><input name="directory" type="checkbox" defaultChecked={initial?.directory} />
        Permitir acesso ao nome, tipo e descrição na API externa sem login</label>
    </>}
    <button className="primary" disabled={busy}>{initial ? "Salvar perfil" : "Criar espaço"}</button>
  </form>;
}

export function CreatorPanel({ account, run, busy, user }) {
  const { stats, sandbox, plans, plan, extraGiB, referred, creator } = account;
  const change = (key, data, remove) => run("/account/" + key, remove ? "DELETE" : "PUT", data);
  return <div className="sp-stack">
    <section className="card sp-stack">
      <h2>Painel de criadores</h2>
      <dl className="sp-numbers">
        {Object.entries({ followers: "Seguidores", posts: "Publicações", likes: "Curtidas", comments: "Comentários",
          spaces: "Espaços", referrals: "Indicações", testOrders: "Pedidos de teste", testSubscriptions: "Assinaturas de teste" })
          .filter(([key]) => key in stats).map(([key, title]) =>
            <div key={key}><dt>{title}</dt><dd>{stats[key]}</dd></div>)}
      </dl>
      <p>{creator ? "Seus canais participam do programa de criadores." : "A adesão identifica seus canais como canais de criador."}</p>
      {creator && sandbox && <small>Sair cancela todas as assinaturas de teste dos seus canais.</small>}
      <button className="secondary" disabled={busy} onClick={() => change("creator", undefined, creator)}>
        {creator ? "Sair do programa" : "Participar do programa"}</button>
    </section>
    <section className="card sp-stack">
      <h2>Indicações</h2>
      <p>Compartilhe <b>@{user.username}</b> com quem você indicou. A contagem não revela os nomes.</p>
      {referred ? <button className="secondary" disabled={busy} onClick={() => change("referral", undefined, true)}>Remover indicação</button>
        : <form className="sp-form" onSubmit={(e) => { e.preventDefault(); change("referral", fields(e.currentTarget)); }}>
          <label>Quem indicou o DataTree?<input required name="username" placeholder="@usuário" maxLength={80} /></label>
          <button className="secondary" disabled={busy}>Registrar indicação</button>
        </form>}
    </section>
    <section className="card sp-stack">
      <h2>{plans[plan].name} · {account.limit / 1024 ** 3} GiB</h2>
      {sandbox ? <form className="sp-form" key={plan + extraGiB} onSubmit={(event) => {
        event.preventDefault();
        const next = fields(event.currentTarget);
        change("plan", { ...next, extraGiB: Number(next.extraGiB) });
      }}>
        <small>Ambiente de teste. A cota é aplicada sem cobrança.</small>
        <label>Plano<select name="plan" defaultValue={plan}>
          {Object.entries(plans).map(([id, row]) =>
            <option value={id} key={id}>{row.name} · {row.bytes / 1024 ** 3} GiB</option>)}
        </select></label>
        <label>Armazenamento adicional<select name="extraGiB" defaultValue={extraGiB}>
          {[0, 5, 20].map((size) => <option key={size} value={size}>{size} GiB</option>)}
        </select></label>
        <button className="secondary" disabled={busy}>Aplicar cota de teste</button>
      </form> : <small>Planos pagos e compras indisponíveis.</small>}
    </section>
  </div>;
}

function Repository({ detail, run, busy, onFlash }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try { setData(await api("/spaces/" + detail.id + "/github")); }
    catch (error) { onFlash(error.message); }
    finally { setLoading(false); }
  }
  return <section className="sp-stack">
    <h3>GitHub</h3>
    {detail.mine && <form className="sp-form" onSubmit={(e) => {
      e.preventDefault();
      run("/" + detail.id + "/github", "PUT", fields(e.currentTarget));
    }}>
      <label>Repositório público<input name="repository" placeholder="organização/projeto" maxLength={140}
        defaultValue={detail.repository} /></label>
      <small>Deixe o campo vazio para desvincular. Apenas o nome será enviado à API pública do GitHub ao consultar.</small>
      <button className="secondary" disabled={busy}>Salvar vínculo</button>
    </form>}
    {detail.repository && <>
      <a href={"https://github.com/" + detail.repository} rel="noopener noreferrer" target="_blank">{detail.repository}</a>
      <button className="secondary" onClick={load} disabled={loading}>Consultar GitHub</button>
      {data && <p role="status">{data.branch} · {data.issues} itens abertos {data.updated && "· " + formatDate(data.updated)}</p>}
    </>}
  </section>;
}

export function calendarFile(event) {
  const instant = (date) => date.replaceAll(/[-:]/g, "").replace(/\.\d{3}/, "");
  const title = event.text.replaceAll("\\", "\\\\").replaceAll(/[;,]/g, "\\$&").replaceAll(/\r\n|[\n\r]/g, "\\n");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DataTree//Agenda//PT", "BEGIN:VEVENT",
    "UID:" + event.id + "@datatree", "DTSTAMP:" + instant(event.createdAt), "DTSTART:" + instant(event.startsAt),
    "SUMMARY:" + title, "END:VEVENT", "END:VCALENDAR", ""];
  const encoder = new TextEncoder();
  const fold = (line) => {
    let size = 0, result = "";
    for (const ch of line) {
      const width = encoder.encode(ch).length;
      if (size + width > 75) { result += "\r\n "; size = 1; }
      result += ch;
      size += width;
    }
    return result;
  };
  return "data:text/calendar;charset=utf-8," + encodeURIComponent(lines.map(fold).join("\r\n"));
}

// Extensions are bundled React components with explicit data access. No user scripts.
export const spaceExtensions = [
  { id: "github", enabled: (detail) => detail.member && (detail.mine || detail.repository), Panel: Repository },
  { id: "calendar", enabled: (detail, row) => row?.kind === "event", Action: ({ row }) =>
    <a href={calendarFile(row)} download="evento.ics">Salvar na agenda</a> },
];

export function Marketplace({ open }) {
  const [search, setSearch] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  React.useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResult(null);
    api("/spaces/catalog?" + new URLSearchParams(search), { signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) setResult(response); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [search]);
  return <section className="sp-stack">
    <h2>Catálogo da comunidade</h2>
    <form className="sp-form" onSubmit={(e) => { e.preventDefault(); setSearch(fields(e.currentTarget)); }}>
      <label>Categoria<select name="kind">
        <option value="">Todas</option>
        {["product", "service", "event", "job"].map((item) =>
          <option key={item} value={item}>{entryKinds[item]}</option>)}
      </select></label>
      <div className="sp-row">
        <input name="q" maxLength={100} aria-label="Pesquisar no catálogo" type="search" placeholder="Item, espaço ou cidade" />
        <button className="secondary">Pesquisar</button>
      </div>
    </form>
    {error ? <p role="alert">{error}</p> : !result ? <small role="status">Carregando catálogo…</small>
      : !result.items.length && <small role="status">Nenhum item encontrado.</small>}
    <div className="sp-list">
      {result?.items.map((row) => <button key={row.id} className="card sp-stack" onClick={() => open(row.spaceId, row.kind)}>
        <small>{entryKinds[row.kind]} · {row.space} {row.city && "· " + row.city}</small>
        <span>{row.text}</span>
        {row.startsAt && <strong>{formatDate(row.startsAt)}</strong>}
        {row.cents > 0 && <strong>{(row.cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</strong>}
      </button>)}
    </div>
    {result?.next && <button className="secondary" onClick={() => setSearch({ ...search, before: result.next })}>Ver mais itens</button>}
  </section>;
}

export function Ownership({ detail, busy, run }) {
  const transfer = detail.transfer;
  const endpoint = "/" + detail.id + "/transfer";
  const candidates = detail.participants.filter((p) => p.id !== detail.owner.id && (!detail.public || p.publicProfile));
  if (!detail.mine && !transfer) return null;
  async function confirm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const proof = { password: form.elements.password.value, otp: form.elements.otp.value };
    const result = detail.mine
      ? await run(endpoint, "POST", { ...proof, recipient: form.elements.recipient.value })
      : await run(endpoint + "/" + transfer.id, "PUT", { ...proof, accept: true });
    if (result) form.reset();
  }
  return <details open={!!transfer && !detail.mine} key={transfer?.id || "owner"}>
    <summary>{detail.mine ? "Transferir propriedade" : "Proposta de transferência"}</summary>
    <div className="sp-stack">
      <small>A pessoa que aceitar receberá o controle do espaço. O antigo responsável continuará como participante.
        O vínculo ao GitHub, a listagem pública na API, os convites, as assinaturas e as licenças de teste serão cancelados.</small>
      {transfer && <>
        <p>@{detail.owner.username} propôs transferir o espaço para @{transfer.recipient.username} até {formatDate(transfer.expiresAt)}.</p>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => run(endpoint + "/" + transfer.id, "DELETE")}>
          {detail.mine ? "Cancelar proposta" : "Recusar transferência"}</button>
      </>}
      {detail.mine && !candidates.length && <small>Convide um participante elegível primeiro. Espaços públicos exigem perfil público.</small>}
      {((detail.mine && !transfer && candidates.length > 0) || (transfer && !detail.mine)) &&
        <form className="sp-form" onSubmit={confirm}>
          {detail.mine && <label>Novo responsável<select name="recipient" required defaultValue="">
            <option value="">Escolher participante</option>
            {candidates.map((person) => <option key={person.id} value={person.id}>@{person.username}</option>)}
          </select></label>}
          <label>Confirme sua senha<input type="password" autoComplete="current-password" name="password" required /></label>
          <label>Código do autenticador, se ativo<input name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
          <button className="primary" disabled={busy}>{detail.mine ? "Enviar proposta por 24 horas" : "Aceitar propriedade"}</button>
        </form>}
    </div>
  </details>;
}
