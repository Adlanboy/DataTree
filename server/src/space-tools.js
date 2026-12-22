import { installTestCheckout } from "./stripe-checkout.js";
import { limiter } from "./security/transport.js";

const repositoryName = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
const publicRepository = (path) => repositoryName.test(path) && ![".", ".."].includes(path.split("/")[1]);
const cityKey = (value) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function installSpaceTools(app, {
  db, valid, root, scoped, locate, members, owners, invalid, text, summary, creator,
  contact, named, now, sandbox, accountPlan, plans, commerceSandbox, canUseLocation, pendingChannelOrders,
}) {
  const update = root + "/account";
  const checkout = installTestCheckout(app, {db, path:update+"/checkout", sandbox, valid, invalid});

  app.get(update, (req, res) => {
    const me = req.user.id;
    const stats = db.prepare(`SELECT
      (SELECT COUNT(*) FROM follows WHERE following_id=@me) followers,
      (SELECT COUNT(*) FROM posts WHERE author_id=@me AND removed_at IS NULL
        AND (publish_at IS NULL OR publish_at<=@at)) posts,
      (SELECT COUNT(*) FROM posts WHERE author_id=@me AND removed_at IS NULL AND publish_at>@at) scheduled,
      (SELECT COUNT(DISTINCT v.user_id) FROM posts p JOIN post_visits v ON v.post_id=p.id
        WHERE p.author_id=@me AND v.user_id<>@me AND p.removed_at IS NULL
        AND (p.publish_at IS NULL OR p.publish_at<=@at)) reach,
      (SELECT COUNT(*) FROM likes l JOIN posts p ON p.id=l.post_id WHERE p.author_id=@me AND p.removed_at IS NULL) likes,
      (SELECT COUNT(*) FROM comments c JOIN posts p ON p.id=c.post_id WHERE p.author_id=@me
        AND p.removed_at IS NULL AND c.deleted_at IS NULL) comments,
      (SELECT COUNT(*) FROM spaces WHERE owner_id=@me) spaces,
      (SELECT COUNT(*) FROM space_referrals WHERE sponsor_id=@me) referrals`).get({ me, at:now() });
    const referred = !!db.prepare("SELECT 1 FROM space_referrals WHERE user_id=?").get(me);
    let passes;
    if (commerceSandbox()) {
      const at = now();
      if (req.query.passes === "1") {
        // Limit the private list to memberships with current access. A creator
        // only receives totals for their own channels, never subscriber IDs.
        const joined = db.prepare(`SELECT g.*, s.cents, s.expires_at FROM space_test_subscriptions s
          JOIN spaces g ON g.id=s.space_id JOIN space_creators c ON c.user_id=g.owner_id
          WHERE s.user_id=? AND s.expires_at>? AND g.kind='channel'
          ORDER BY s.expires_at,g.id`).all(me,at);
        const subscriptions = [];
        for (const row of joined) {
          const channel = summary(row,me);
          if (channel?.member) subscriptions.push({id:channel.id,name:channel.name,owner:channel.owner.username,
            cents:row.cents,expiresAt:row.expires_at});
        }
        const channels = db.prepare(`SELECT g.id,g.name,COUNT(*) AS active,SUM(s.cents) AS cents
          FROM spaces g JOIN space_test_subscriptions s ON g.id=s.space_id
          JOIN space_creators c ON c.user_id=g.owner_id
          WHERE g.owner_id=? AND g.kind='channel' AND s.expires_at>?
          GROUP BY g.id,g.name ORDER BY cents DESC,g.id`).all(me,at);
        passes={subscriptions,channels};
        const pending=pendingChannelOrders(me);
        if (pending.length) passes.pending=pending;
      }
      stats.testOrders = db.prepare(`SELECT COUNT(*) n FROM space_test_orders o
        JOIN space_entries e ON e.id=o.entry_id WHERE e.author_id=?`).get(me).n;
      const active = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(s.cents),0) cents FROM space_test_subscriptions s
        JOIN spaces g ON g.id=s.space_id WHERE g.owner_id=? AND s.expires_at>?`).get(me, at);
      stats.testSubscriptions = active.n;
      stats.testSubscriptionCents = active.cents;
    }
    res.json({ stats, passes, checkout:checkout(me), sandbox: commerceSandbox(), creator: !!creator.get(me), referred, plans, ...accountPlan(db, me) });
  });
  app.put(update + "/plan", sandbox, (req, res) => {
    if (checkout(req.user.id)) return res.status(409).json({error:"Use o checkout de teste."});
    const { plan, extraGiB } = req.body || {};
    if (typeof plan !== "string" || !Object.hasOwn(plans, plan) || ![0, 5, 20].includes(extraGiB))
      throw invalid("Plano de teste inválido.");
    db.prepare(`INSERT INTO test_plans VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
      plan=excluded.plan,extra_gib=excluded.extra_gib,changed_at=excluded.changed_at`)
      .run(req.user.id, plan, extraGiB, now());
    res.json(accountPlan(db, req.user.id));
  });
  app.put(update + "/creator", (req, res) => {
    db.prepare("INSERT OR IGNORE INTO space_creators VALUES (?,?)").run(req.user.id, now());
    res.status(204).end();
  });
  app.delete(update + "/creator", (req, res) => {
    db.transaction(() => {
      db.prepare("DELETE FROM space_creators WHERE user_id=?").run(req.user.id);
      db.prepare("DELETE FROM space_test_subscriptions WHERE space_id IN (SELECT id FROM spaces WHERE owner_id=?)").run(req.user.id);
    })();
    res.status(204).end();
  });
  app.put(update + "/referral", (req, res) => {
    const sponsor = named.get(text(req.body?.username, "Indicação", 80).toLowerCase().replace(/^@/, ""));
    if (!sponsor?.public_profile || sponsor.id === req.user.id || !contact(req.user.id, sponsor.id))
      throw invalid("Indique outro perfil público válido.");
    if (!db.prepare("INSERT OR IGNORE INTO space_referrals VALUES (?,?,?)").run(req.user.id, sponsor.id, now()).changes)
      return res.status(409).json({ error: "Indicação registrada anteriormente." });
    res.status(204).end();
  });
  app.delete(update + "/referral", (req, res) => {
    db.prepare("DELETE FROM space_referrals WHERE user_id=?").run(req.user.id);
    res.status(204).end();
  });

  app.get(root + "/local", (req, res) => {
    const city = cityKey(text(req.query.city, "Cidade", 100, { required: true }));
    if (city.length < 2) throw invalid("Informe uma cidade.");
    if (!canUseLocation(req.user.id)) return res.status(403).json({ error: "Busca por cidade indisponível." });
    const output = [];
    const rows = db.prepare("SELECT * FROM spaces WHERE public=1 AND city<>'' ORDER BY created_at DESC");
    for (const row of rows.iterate()) {
      if (!cityKey(row.city).includes(city) || !canUseLocation(row.owner_id)) continue;
      const group = summary(row, req.user.id);
      if (!group?.public) continue;
      output.push({ id: row.id, spaceId: row.id, city: row.city, kind: row.kind, name: row.name });
      const events = db.prepare(`SELECT * FROM space_entries WHERE space_id=? AND
        (kind='job' OR (kind='event' AND starts_at>=?)) ORDER BY starts_at LIMIT 10`).all(row.id, now());
      for (const entry of events) if (contact(req.user.id, entry.author_id) && canUseLocation(entry.author_id))
        output.push({ id: entry.id, spaceId: row.id, city: row.city, kind: entry.kind,
          name: entry.body.slice(0, 100), startsAt: entry.starts_at });
      if (output.length >= 50) break;
    }
    res.json(output.slice(0, 50));
  });

  // Only opt-in organization data. No account identifiers, coordinates or member content.
  app.get("/api/v1/spaces", limiter(60, 60000), (req, res) => {
    const cursor = text(req.query.before ?? "", "Cursor", 100);
    const records = db.prepare(`SELECT s.id,s.kind,s.name,s.description FROM spaces s
      JOIN users u ON s.owner_id=u.id WHERE u.public_profile=1 AND u.banned_at IS NULL
      AND (u.suspended_until IS NULL OR u.suspended_until<=@date) AND s.public=1 AND s.directory=1
      AND (@cursor='' OR s.id<@cursor) ORDER BY s.id DESC LIMIT 51`).all({ date: now(), cursor });
    const items = records.slice(0, 50);
    res.json({ items, next: records.length > items.length ? items.at(-1).id : null });
  });

  app.put(scoped + "/github", locate, owners, (req, res) => {
    const repo = text(req.body?.repository, "Repositório", 140);
    if (repo && !publicRepository(repo)) throw invalid("Use a forma organização/repositório.");
    db.prepare("UPDATE spaces SET repository=? WHERE id=?").run(repo || null, req.space.id);
    res.status(204).end();
  });
  app.get(scoped + "/github", locate, members, limiter(6, 60000, (req) => req.user.id), async (req, res) => {
    const repo = req.space.repository;
    if (!repo || !publicRepository(repo)) throw invalid("Repositório indisponível.");
    const failed = () => res.status(503).json({ error: "Não foi possível consultar o repositório público." });
    try {
      const result = await fetch("https://api.github.com/repos/" + repo, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "DataTree" },
        signal: AbortSignal.timeout(5000), redirect: "error",
      });
      if (!result.ok) return failed();
      const data = await result.json();
      if (data.private !== false || data.full_name?.toLowerCase() !== repo.toLowerCase() ||
          typeof data.default_branch !== "string" || !data.default_branch ||
          !Number.isSafeInteger(data.open_issues_count) || data.open_issues_count < 0 ||
          (data.pushed_at != null && (typeof data.pushed_at!=="string" || !Number.isFinite(Date.parse(data.pushed_at))))) return failed();
      if (!valid(req.user)) return res.status(401).json({ error: "Sessão expirada." });
      // Membership and block status may have changed during the request.
      if (!summary(db.prepare("SELECT * FROM spaces WHERE id=? AND repository=?").get(req.space.id, repo), req.user.id)?.member)
        return res.status(403).json({ error: "Sem acesso." });
      res.json({ name: data.full_name, branch: data.default_branch, issues: data.open_issues_count, updated: data.pushed_at });
    } catch { failed(); }
  });
}
