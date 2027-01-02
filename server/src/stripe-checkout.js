import { randomUUID } from "node:crypto";
import { commerceSandbox, plans } from "./plans.js";
import { limiter } from "./security/transport.js";

const hour = 3600000;
const endpoint = "https://api.stripe.com/v1/checkout/sessions";

export function stripeTestConfig(env = process.env) {
  const key = env.DATATREE_STRIPE_TEST_KEY;
  if (!key || !commerceSandbox(env)) return null;
  const error = () => new Error("Checkout requer credencial Stripe de teste, origem confiável e valores de teste em centavos.");
  if (!/^sk_test_[a-zA-Z0-9]{16,200}$/.test(key)) throw error();
  let origin;
  try { origin = new URL(env.CLIENT_ORIGIN || "http://localhost:5173"); }
  catch { throw error(); }
  if ((origin.protocol !== "https:" && !(origin.protocol === "http:" &&
      ["localhost","127.0.0.1","[::1]"].includes(origin.hostname))) ||
      origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw error();
  function price(label) {
    const amount = Number(env["DATATREE_STRIPE_" + label + "_CENTS"]);
    if (!Number.isSafeInteger(amount) || amount < 500 || amount > 1000000) throw error();
    return amount;
  }
  return { key, returnTo: origin.origin + "/?space=account",
    prices: { free: 0, plus: price("PLUS"), business: price("BUSINESS"), unit: price("5GIB") } };
}

// Only opaque order IDs and test product details are sent to Stripe. No customer identity.
export async function retrieveTestSession(config, order, description) {
  const { key, returnTo } = config;
  // Leave at least 30 minutes for the hosted checkout, even on late retries.
  const deadline = order.session ? order.deadline : order.deadline + hour;
  const body = new URLSearchParams({
    mode: "payment", success_url: returnTo, cancel_url: returnTo,
    expires_at: String(Math.floor(deadline / 1000)), client_reference_id: order.id,
    "line_items[0][price_data][currency]": "brl",
    "line_items[0][price_data][product_data][name]":
      description ?? "Teste DataTree · " + plans[order.plan].name + " + " + order.extra_gib + " GiB",
    "line_items[0][price_data][unit_amount]": String(order.cents),
    "line_items[0][quantity]": "1", "payment_method_types[0]": "card",
  });
  const headers = { Authorization: "Bearer " + key };
  const existing = order.session;
  if (!existing) headers["Idempotency-Key"] = order.id;
  const response = await fetch(endpoint + (existing ? "/" + existing : ""), {
    headers, method: existing ? "GET" : "POST", body: existing ? undefined : body,
    redirect: "error", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error();
  }
  const data = await response.json();
  if (data.livemode !== false || typeof data.id !== "string" || !/^cs_test_[a-zA-Z0-9]{1,180}$/.test(data.id) ||
      (existing && data.id !== existing) || data.client_reference_id !== order.id ||
      data.mode !== "payment" || data.amount_total !== order.cents || data.currency !== "brl") throw Error();
  if (existing && data.status === "complete" && data.payment_status === "paid") return {paid:true};
  if (data.status !== "open" || data.payment_status !== "unpaid") throw Error();
  const url = new URL(data.url);
  if (url.origin !== "https://checkout.stripe.com" || url.username || url.password ||
      !url.pathname.startsWith("/c/pay/" + data.id)) throw Error();
  return {session:data.id, url:url.href, deadline};
}

export function installTestCheckout(app, {db, path, sandbox, invalid, valid}) {
  const config = stripeTestConfig();
  if (!config) return () => null;
  const current = db.prepare("SELECT * FROM stripe_test_orders WHERE user_id=? AND deadline>?");
  const active = (me) => current.get(me,Date.now());
  const stale = res => res.status(409).json({error:"Pedido alterado ou vencido. Reabra o painel."});
  const lookup = (req,res) => {
    const order = active(req.user.id);
    if (order?.id === req.params.id) return order;
    res.status(404).json({error:"Pedido de teste indisponível."});
  };
  const rate = limiter(10,60000,req=>req.user.id);
  app.post(path,sandbox,rate,(req,res)=>{
    const { plan,extraGiB } = req.body || {};
    if (typeof plan !== "string" || !Object.hasOwn(plans,plan) || ![0,5,20].includes(extraGiB))
      throw invalid("Plano de teste inválido.");
    const cents = config.prices[plan] + config.prices.unit * extraGiB / 5;
    if (!cents) throw invalid("O plano gratuito dispensa checkout.");
    const me = req.user.id;
    if (active(me)) return stale(res);
    db.prepare(`INSERT OR REPLACE INTO stripe_test_orders (user_id,id,plan,extra_gib,cents,deadline)
      VALUES (?,?,?,?,?,?)`).run(me,randomUUID(),plan,extraGiB,cents,Date.now()+hour);
    res.sendStatus(204);
  });
  app.post(path+"/:id/verify",sandbox,rate,async(req,res)=>{
    const order = lookup(req,res);
    if (!order) return;
    if (order.paid) return res.sendStatus(204);
    let result;
    try { result = await retrieveTestSession(config,order); }
    catch { return res.status(503).json({error:"Não foi possível validar o checkout de teste. Tente novamente ou cancele."}); }
    if (!commerceSandbox() || !valid(req.user)) return res.sendStatus(403);
    // Only the same pending order may change. Never renew an existing grant on retry.
    const updated = db.prepare(`UPDATE stripe_test_orders SET session=?,paid=?,deadline=?
      WHERE user_id=? AND id=? AND paid=0 AND deadline>? AND (session IS NULL OR session=?)`)
      .run(order.session || result.session,Number(!!result.paid),result.paid ? Date.now()+30*24*hour : result.deadline,
        req.user.id,order.id,Date.now(),order.session || result.session);
    if (!updated.changes) return stale(res);
    if (result.paid) return res.sendStatus(204);
    res.json({url:result.url,id:order.id});
  });
  app.delete(path+"/:id",sandbox,(req,res)=>{
    db.prepare("DELETE FROM stripe_test_orders WHERE user_id=? AND id=?").run(req.user.id,req.params.id);
    res.sendStatus(204);
  });
  return me => {
    if (!commerceSandbox()) return null;
    const row=active(me);
    return {prices:config.prices,order:row && {id:row.id,plan:row.plan,extraGiB:row.extra_gib,cents:row.cents,
      deadline:row.deadline,paid:!!row.paid,started:!!row.session}};
  };
}
