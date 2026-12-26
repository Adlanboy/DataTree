import { useSpaceLanguage } from "./space-english.js";
import React, { useId, useState } from "react";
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
export const formatDate = (value, locale = "pt-BR") => new Date(value).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });

export function SpaceForm({ initial, parent, onSave, busy, restricted }) {
  const { t } = useSpaceLanguage();
  const [published, setPublished] = useState(initial?.public || false);
  return <form className="sp-form" onSubmit={(event) => {
    event.preventDefault();
    onSave({ ...fields(event.currentTarget), parent, public: !restricted && published });
  }}>
    {!initial && <label>{t("Formato")}<select name="kind" defaultValue={parent ? "project" : "group"}>
      {Object.entries(groupKinds).filter(([id]) => !parent || id === "project")
        .map(([id, title]) => <option value={id} key={id}>{t(title)}</option>)}
    </select></label>}
    <label>{t("Nome")}<input name="name" required maxLength={100} defaultValue={initial?.name} /></label>
    <label>{t("Descrição")}<textarea name="description" rows={3} maxLength={800} defaultValue={initial?.description} /></label>
    {restricted ? <small>{t("A proteção de localização mantém o espaço privado e oculta a cidade.")}</small>
      : <label>{t("Cidade ou região")}<input name="city" maxLength={80} defaultValue={initial?.city} /></label>}
    {parent ? <small>{t("As pessoas do grupo que aceitam mensagens receberão convites. O projeto será privado.")}</small>
      : !restricted && (!initial || initial.public) && <label className="sp-check"><input type="checkbox" checked={published}
        onChange={(event) => setPublished(event.target.checked)} />{t("Público para a comunidade DataTree")}</label>}
    {!restricted && published && <>
      <small>{t("Qualquer pessoa cadastrada pode entrar. A cidade, as vagas, os eventos e o catálogo ficam visíveis na busca.")}</small>
      <label className="sp-check"><input name="directory" type="checkbox" defaultChecked={initial?.directory} />
        {t("Permitir acesso ao nome, tipo e descrição na API externa sem login")}</label>
    </>}
    <button className="primary" disabled={busy}>{initial ? t("Salvar perfil") : t("Criar espaço")}</button>
  </form>;
}

function TestOrder({ order, plans, run, busy, channel }) {
  const { t, locale } = useSpaceLanguage();
  const [link,setLink] = useState(null);
  const path = (channel || "/account") + "/checkout/" + order.id;
  const verify = () => {
    setLink(null);
    run(path + "/verify","POST",undefined,(result) => {
      if (result?.id === order.id && result.url?.startsWith("https://checkout.stripe.com/c/pay/cs_test_"))
        setLink(result.url);
    });
  };
  return <div className="sp-stack">
    <p>{channel ? t("Acesso de teste ao canal por 30 dias") : t(plans[order.plan].name)+" + "+order.extraGiB+" GiB"} · {price(order.cents,locale)}</p>
    <small>{order.paid ? t("Teste ativo até") : t("Pedido de teste válido até")} {formatDate(order.deadline,locale)}</small>
    {!order.paid && <>
      <small>{t("O Stripe receberá um código aleatório e os detalhes deste pedido. Use apenas dados de teste. Após concluir, volte e verifique o pagamento.")}</small>
      {link && <a href={link} target="_blank" rel="noopener noreferrer">{t("Abrir Stripe em modo de teste")}</a>}
      <button type="button" disabled={busy} className="primary" onClick={verify}>
        {order.started ? t("Verificar pagamento de teste") : t("Gerar link no Stripe de teste")}
      </button>
    </>}
    <button type="button" className="secondary" disabled={busy} onClick={()=>run(path,"DELETE")}>
      {order.paid ? t("Encerrar teste e voltar ao gratuito") : t("Cancelar pedido no DataTree")}
    </button>
  </div>;
}

function price(cents, locale) {
  return (cents / 100).toLocaleString(locale, {style:"currency", currency:"BRL"});
}

export function ChannelPass({ detail, run, busy }) {
  const { t, locale } = useSpaceLanguage();
  const { id, owner, mine, subscribedUntil, subscribedCents, subscriptionCents } = detail;
  const path = "/" + id + "/subscription";
  if (!Number.isSafeInteger(subscriptionCents)) return null;
  if (mine) return <details>
    <summary>{t("Preço de teste por 30 dias")} · {price(subscriptionCents, locale)}</summary>
    <form key={subscriptionCents} className="sp-form" onSubmit={(event) => {
      event.preventDefault();
      const value = event.currentTarget.elements.price.valueAsNumber;
      run(path + "/price", "PUT", { cents: Math.round(value * 100) });
    }}>
      <label>{t("Valor simulado em reais")}<input type="number" name="price" inputMode="decimal" required
        min="0" max="10000" step="0.01" defaultValue={(subscriptionCents / 100).toFixed(2)} disabled={busy}/></label>
      <small>{t("Sem cobrança. Alterações valem só para novas assinaturas.")}</small>
      <button type="submit" className="secondary" disabled={busy}>{t("Salvar preço de teste")}</button>
    </form>
  </details>;
  const active = !!subscribedUntil;
  const checkout = !active && subscriptionCents>0 && detail.channelCheckout;
  if (checkout?.order) return <TestOrder key={checkout.order.id} order={checkout.order} channel={path} run={run} busy={busy} />;
  if (checkout && subscriptionCents<500) return <small>{t("O preço deste canal está abaixo do mínimo do checkout de teste.")}</small>;
  return <div className="sp-stack">
    <small>{t("Valor simulado por 30 dias")} · {price(active ? subscribedCents : subscriptionCents, locale)}</small>
    <small>{t("Sem renovação automática. Cancelar ou sair encerra o acesso imediatamente.")}</small>
    <button className="secondary" disabled={busy} onClick={() => active ? run(path, "DELETE", {expiresAt:subscribedUntil,cents:subscribedCents})
      : run(path, "PUT", { cents: subscriptionCents, creatorId: owner.id })}>
      {active ? t("Cancelar assinatura de teste · até") + " " + formatDate(subscribedUntil, locale) : checkout ? t("Revisar assinatura de teste no Stripe") : t("Assinar por 30 dias sem cobrança · teste")}
    </button>
  </div>;
}

function PassOverview({ passes, open, busy, run }) {
  const [review, setReview] = useState(null);
  const panelId = useId();
  const { t, locale } = useSpaceLanguage();
  const { subscriptions, channels, pending=[] } = passes;
  if (!subscriptions.length && !channels.length && !pending.length) return null;
  return <>
    {pending.length > 0 && <section className="card sp-stack" aria-label={t("Pedidos de canais pendentes")}>
      <h2>{t("Pedidos de canais pendentes")}</h2>
      <small>{t("Abra o canal para revisar, verificar ou cancelar o pedido de teste.")}</small>
      <div className="sp-list">
        {pending.map(item => <button key={item.id} type="button" className="card sp-stack" disabled={busy} onClick={() => open(item.id)}>
          <strong>{item.name}</strong>
          <span>@{item.owner} · {price(item.cents,locale)}</span>
          <span>{item.started ? t("Verificar pagamento de teste") : t("Revisar pedido de teste")}</span>
          <small>{t("Pedido de teste válido até")} <time dateTime={item.expiresAt}>{formatDate(item.expiresAt,locale)}</time></small>
        </button>)}
      </div>
    </section>}
    {subscriptions.length > 0 && <section className="card sp-stack" aria-label={t("Minhas assinaturas de teste")}>
      <h2>{t("Minhas assinaturas de teste")}</h2>
      <small>{t("Sem renovação automática. Abra o canal para ver o conteúdo.")}</small>
      <div className="sp-list">
        {subscriptions.map(item => {
          // A refreshed offer or a new expiry needs a new confirmation.
          const confirming = review === item;
          const nameId = panelId + "-" + item.id;
          return <fieldset key={item.id} className="sp-stack" aria-labelledby={nameId}>
            <button type="button" className="card sp-stack" disabled={busy} onClick={() => open(item.id)}>
              <strong id={nameId}>{item.name}</strong>
              <span>@{item.owner} · {price(item.cents,locale)}</span>
              <small>{t("Acesso até")} <time dateTime={item.expiresAt}>{formatDate(item.expiresAt,locale)}</time></small>
            </button>
            <button type="button" className="secondary" disabled={busy} aria-expanded={confirming}
              aria-describedby={nameId} onClick={() => setReview(confirming ? null : item)}>
              {confirming ? t("Manter assinatura") : t("Cancelar assinatura de teste")}
            </button>
            {confirming && <>
              <small role="status" id={nameId+"-notice"}>{t("O cancelamento encerra o acesso ao conteúdo exclusivo imediatamente. Você continua no canal.")}</small>
              <button type="button" className="secondary" disabled={busy} aria-describedby={nameId+" "+nameId+"-notice"}
                onClick={() => run("/"+encodeURIComponent(item.id)+"/subscription","DELETE",{expiresAt:item.expiresAt,cents:item.cents})}>
                {t("Confirmar cancelamento")}
              </button>
            </>}
          </fieldset>;
        })}
      </div>
    </section>}
    {channels.length > 0 && <section className="card sp-stack" aria-label={t("Assinaturas de teste por canal")}>
      <h2>{t("Assinaturas de teste por canal")}</h2>
      <div className="sp-list">
        {channels.map(item => <button key={item.id} className="card sp-stack" disabled={busy} onClick={() => open(item.id)}>
          <strong>{item.name}</strong>
          <small>{t("Assinaturas ativas")} · {item.active}</small>
          <span>{t("Total simulado")} · {price(item.cents,locale)}</span>
        </button>)}
      </div>
    </section>}
  </>;
}

export function CreatorPanel({ account, run, busy, user, open }) {
  const { t, locale } = useSpaceLanguage();
  const { stats, sandbox, checkout, plans, plan, extraGiB, referred, creator } = account;
  const change = (key, data, remove) => run("/account/" + key, remove ? "DELETE" : "PUT", data);
  return <div className="sp-stack">
    {sandbox && account.passes && <PassOverview passes={account.passes} open={open} busy={busy} run={run} />}
    <section className="card sp-stack">
      <h2>{t("Painel de criadores")}</h2>
      <dl className="sp-numbers">
        {Object.entries({ followers: t("Seguidores"), posts: t("Publicações"),
          scheduled: t("Agendadas"), reach: t("Contas alcançadas"), likes: t("Curtidas"), comments: t("Comentários"),
          spaces: t("Espaços"), referrals: t("Indicações"), testOrders: t("Pedidos de teste"), testSubscriptions: t("Assinaturas de teste") })
          .filter(([key]) => key in stats).map(([key, title]) =>
            <div key={key}><dt>{title}</dt><dd>{stats[key]}</dd></div>)}
      </dl>
      {"reach" in stats && <small>{t("Cada conta que viu suas publicações conta uma vez. O alcance diminui quando alguém limpa o histórico.")}</small>}
      {sandbox && creator && Number.isSafeInteger(stats.testSubscriptionCents) &&
        <p>{t("Total simulado das assinaturas ativas")} · {price(stats.testSubscriptionCents, locale)}</p>}
      <p>{creator ? t("Seus canais participam do programa de criadores.") : t("A adesão identifica seus canais como canais de criador.")}</p>
      {creator && sandbox && <small>{t("Sair cancela todas as assinaturas de teste dos seus canais.")}</small>}
      <button className="secondary" disabled={busy} onClick={() => change("creator", undefined, creator)}>
        {creator ? t("Sair do programa") : t("Participar do programa")}</button>
    </section>
    <section className="card sp-stack">
      <h2>{t("Indicações")}</h2>
      <p>{t("Compartilhe")} <b>@{user.username}</b> {t("com quem você indicou. A contagem não revela os nomes.")}</p>
      {referred ? <button className="secondary" disabled={busy} onClick={() => change("referral", undefined, true)}>{t("Remover indicação")}</button>
        : <form className="sp-form" onSubmit={(e) => { e.preventDefault(); change("referral", fields(e.currentTarget)); }}>
          <label>{t("Quem indicou o DataTree?")}<input required name="username" placeholder={t("@usuário")} maxLength={80} /></label>
          <button className="secondary" disabled={busy}>{t("Registrar indicação")}</button>
        </form>}
    </section>
    <section className="card sp-stack">
      <h2>{t(plans[plan].name)} · {account.limit / 1024 ** 3} GiB</h2>
      {sandbox && checkout?.order ? <TestOrder key={checkout.order.id} order={checkout.order} plans={plans} run={run} busy={busy} />
        : sandbox ? <form className="sp-form" key={plan + extraGiB} onSubmit={(event) => {
        event.preventDefault();
        const next = fields(event.currentTarget);
        const data = { ...next, extraGiB: Number(next.extraGiB) };
        if (checkout) run("/account/checkout","POST",data);
        else change("plan", data);
      }}>
        <small>{checkout ? t("Teste via Stripe por 30 dias, sem cobrança real. Confira os valores antes de gerar o link.") : t("Ambiente de teste. A cota é aplicada sem cobrança.")}</small>
        <label>{t("Plano")}<select name="plan" defaultValue={checkout ? "plus" : plan}>
          {Object.entries(plans).map(([id, row]) =>
            <option value={id} key={id}>{t(row.name)} · {row.bytes / 1024 ** 3} GiB{checkout && " · " + price(checkout.prices[id],locale)}</option>)}
        </select></label>
        <label>{t("Armazenamento adicional")}<select name="extraGiB" defaultValue={extraGiB}>
          {[0, 5, 20].map((size) => <option key={size} value={size}>{size} GiB{checkout && " · " + price(checkout.prices.unit * size / 5,locale)}</option>)}
        </select></label>
        <button className="secondary" disabled={busy}>{checkout ? t("Revisar pedido de teste") : t("Aplicar cota de teste")}</button>
      </form> : <small>{t("Planos pagos e compras indisponíveis.")}</small>}
    </section>
  </div>;
}

function Repository({ detail, run, busy, onFlash }) {
  const { t, locale } = useSpaceLanguage();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setData(null);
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
      <label>{t("Repositório público")}<input name="repository" placeholder={t("organização/projeto")} maxLength={140}
        defaultValue={detail.repository} /></label>
      <small>{t("Deixe o campo vazio para desvincular. Apenas o nome será enviado à API pública do GitHub ao consultar.")}</small>
      <button className="secondary" disabled={busy}>{t("Salvar vínculo")}</button>
    </form>}
    {detail.repository && <>
      <a href={"https://github.com/" + detail.repository} rel="noopener noreferrer" target="_blank">{detail.repository}</a>
      <button className="secondary" onClick={load} disabled={loading}>{t("Consultar GitHub")}</button>
      {data && <p role="status">{data.branch} · {data.issues} {t("itens abertos")} {data.updated && "· " + formatDate(data.updated, locale)}</p>}
    </>}
  </section>;
}

export function calendarFile(input) {
  const instant = (date) => date.replaceAll(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DataTree//Agenda//PT"];
  for (const event of Array.isArray(input) ? input : [input]) {
    const title = event.text.replaceAll("\\", "\\\\").replaceAll(/[;,]/g, "\\$&").replaceAll(/\r\n|[\n\r]/g, "\\n");
    lines.push("BEGIN:VEVENT", "UID:" + event.id + "@datatree",
      "DTSTAMP:" + instant(event.createdAt), "DTSTART:" + instant(event.startsAt),
      "SUMMARY:" + title, "END:VEVENT");
  }
  lines.push("END:VCALENDAR", "");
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

function CalendarExport({ row }) {
  const { t } = useSpaceLanguage();
  return <a href={calendarFile(row)} download="evento.ics">{t("Salvar na agenda")}</a>;
}

// Extensions are bundled React components with explicit data access. No user scripts.
export const spaceExtensions = [
  { id: "github", enabled: (detail) => detail.member && (detail.mine || detail.repository), Panel: Repository },
  { id: "calendar", enabled: (detail, row) => row?.kind === "event", Action: CalendarExport },
];

export function Marketplace({ open }) {
  const { t, locale } = useSpaceLanguage();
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
    <h2>{t("Catálogo da comunidade")}</h2>
    <form className="sp-form" onSubmit={(e) => { e.preventDefault(); setSearch(fields(e.currentTarget)); }}>
      <label>{t("Categoria")}<select name="kind">
        <option value="">{t("Todas")}</option>
        {["product", "service", "event", "job"].map((item) =>
          <option key={item} value={item}>{t(entryKinds[item])}</option>)}
      </select></label>
      <div className="sp-row">
        <input name="q" maxLength={100} aria-label={t("Pesquisar no catálogo")} type="search" placeholder={t("Item, espaço ou cidade")} />
        <button className="secondary">{t("Pesquisar")}</button>
      </div>
    </form>
    {error ? <p role="alert">{error}</p> : !result ? <small role="status">{t("Carregando catálogo…")}</small>
      : !result.items.length && <small role="status">{t("Nenhum item encontrado.")}</small>}
    <div className="sp-list">
      {result?.items.map((row) => <button key={row.id} className="card sp-stack" onClick={() => open(row.spaceId, row.kind)}>
        <small>{t(entryKinds[row.kind])} · {row.space} {row.city && "· " + row.city}</small>
        <span>{row.text}</span>
        {row.startsAt && <strong>{formatDate(row.startsAt, locale)}</strong>}
        {row.cents > 0 && <strong>{(row.cents / 100).toLocaleString(locale, { style: "currency", currency: "BRL" })}</strong>}
      </button>)}
    </div>
    {result?.next && <button className="secondary" onClick={() => setSearch({ ...search, before: result.next })}>{t("Ver mais itens")}</button>}
  </section>;
}

export function Ownership({ detail, busy, run }) {
  const { t, locale } = useSpaceLanguage();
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
    <summary>{detail.mine ? t("Transferir propriedade") : t("Proposta de transferência")}</summary>
    <div className="sp-stack">
      <small>{t("A pessoa que aceitar receberá o controle do espaço. O antigo responsável continuará como participante. O vínculo ao GitHub, a listagem pública na API, os convites, as extensões, as assinaturas e as licenças de teste serão cancelados.")}</small>
      {transfer && <>
        <p>@{detail.owner.username} {t("propôs transferir o espaço para @")}{transfer.recipient.username} {t("até")} {formatDate(transfer.expiresAt, locale)}.</p>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => run(endpoint + "/" + transfer.id, "DELETE")}>
          {detail.mine ? t("Cancelar proposta") : t("Recusar transferência")}</button>
      </>}
      {detail.mine && !candidates.length && <small>{t("Convide um participante elegível primeiro. Espaços públicos exigem perfil público.")}</small>}
      {((detail.mine && !transfer && candidates.length > 0) || (transfer && !detail.mine)) &&
        <form className="sp-form" onSubmit={confirm}>
          {detail.mine && <label>{t("Novo responsável")}<select name="recipient" required defaultValue="">
            <option value="">{t("Escolher participante")}</option>
            {candidates.map((person) => <option key={person.id} value={person.id}>@{person.username}</option>)}
          </select></label>}
          <label>{t("Confirme sua senha")}<input type="password" autoComplete="current-password" name="password" required /></label>
          <label>{t("Código do autenticador, se ativo")}<input name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
          <button className="primary" disabled={busy}>{detail.mine ? t("Enviar proposta por 24 horas") : t("Aceitar propriedade")}</button>
        </form>}
    </div>
  </details>;
}
