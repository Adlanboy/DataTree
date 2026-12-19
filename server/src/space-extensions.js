import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Only the application implements metrics. A manifest cannot supply executable code,
// endpoints, database queries, markup, labels for permissions or property selectors.
const permissions = {
  "tasks.status": "Situação das tarefas",
  "tasks.dates": "Datas das tarefas",
  "events.dates": "Datas dos eventos",
  "polls.total": "Quantidade de enquetes",
  "polls.results": "Totais de votos",
};
const metrics = {
  "tasks.open": ["Tarefas em aberto", ["tasks.status"], (item) => +(item.kind === "task" && !item.done)],
  "tasks.completed": ["Tarefas concluídas", ["tasks.status"], (item) => +(item.kind === "task" && item.done)],
  "tasks.overdue": ["Tarefas atrasadas", ["tasks.status", "tasks.dates"],
    (item, now) => +(item.kind === "task" && !item.done && Date.parse(item.startsAt) < now)],
  "events.upcoming": ["Próximos eventos", ["events.dates"],
    (item, now) => +(item.kind === "event" && Date.parse(item.startsAt) >= now)],
  "polls.count": ["Enquetes", ["polls.total"], (item) => +(item.kind === "poll")],
  "polls.ballots": ["Votos nas enquetes", ["polls.results"],
    (item) => item.kind === "poll" ? item.results.reduce((sum, result) => sum + result.count, 0) : 0],
};

export function parseSpaceCatalog(manifests) {
  const reject = () => { throw Error("Catálogo de extensões dos espaços inválido."); };
  if (!Array.isArray(manifests) || manifests.length > 16) reject();
  const catalog = new Map();
  for (const manifest of manifests) {
    if (!manifest || Object.keys(manifest).sort().join(",") !== "id,metrics,name,version") reject();
    const { id, version, name, metrics: keys } = manifest;
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(id) || catalog.has(id)
        || !Number.isSafeInteger(version) || version < 1 || typeof name !== "string"
        || !/^[\p{L}\d][\p{L}\p{M}\d .()-]{1,59}$/u.test(name)
        || !Array.isArray(keys) || !keys.length || keys.length > 6 || new Set(keys).size !== keys.length
        || keys.some((key) => typeof key !== "string" || !Object.hasOwn(metrics, key))) reject();
    const scopes = [...new Set(keys.flatMap((key) => metrics[key][1]))].sort();
    const revision = createHash("sha256").update(JSON.stringify([id, version, name, keys, scopes])).digest("hex");
    catalog.set(id, { id, version, name, revision, metrics: keys,
      permissions: scopes.map((key) => ({ key, label: permissions[key] })) });
  }
  return catalog;
}

export function installSpaceExtensions(app, { db, scoped, locate, owners, members, now }) {
  const catalog = parseSpaceCatalog(JSON.parse(readFileSync(new URL("./space-extensions.json", import.meta.url), "utf8")));
  const path = scoped + "/extensions/:extensionId";
  // Withdrawal or an update invalidates previous approvals even on later rollback.
  const revisions = JSON.stringify([...catalog.values()].map(({ revision }) => revision));
  db.prepare("DELETE FROM space_extensions WHERE revision NOT IN (SELECT value FROM json_each(?))").run(revisions);
  const installed = db.prepare("SELECT * FROM space_extensions WHERE space_id=? AND owner_id=?");
  const grant = db.prepare(`INSERT INTO space_extensions(space_id,owner_id,extension_id,revision,approved_at)
    VALUES (?,?,?,?,?) ON CONFLICT(space_id,extension_id) DO UPDATE SET
    owner_id=excluded.owner_id,revision=excluded.revision,approved_at=excluded.approved_at
    WHERE space_extensions.revision <> excluded.revision OR space_extensions.owner_id <> excluded.owner_id`);
  const revoke = db.prepare("DELETE FROM space_extensions WHERE space_id=? AND extension_id=?");
  const find = (req, res, next) => {
    if (!catalog.has(req.params.extensionId)) return res.status(404).json({ error: "Extensão indisponível." });
    next();
  };
  app.put(path, locate, members, owners, find, (req, res) => {
    const ext = catalog.get(req.params.extensionId);
    if (req.body?.revision !== ext.revision)
      return res.status(409).json({ error: "A extensão mudou. Atualize o espaço e revise as permissões." });
    const accepted = req.body.permissions;
    if (!Array.isArray(accepted) || accepted.length !== ext.permissions.length ||
        !ext.permissions.every(({ key }) => accepted.includes(key)))
      return res.status(403).json({ error: "Confirme as permissões da extensão." });
    grant.run(req.space.id, req.user.id, ext.id, ext.revision, now());
    res.status(204).end();
  });
  app.delete(path, locate, members, owners, find, (req, res) => {
    revoke.run(req.space.id, req.params.extensionId);
    res.status(204).end();
  });

  // Use the same authorized page that is about to be returned to this user.
  // Never query the underlying rows independently or share aggregates across users.
  return function panels(space, entries) {
    if (!space.member) return [];
    const grants = new Map(installed.all(space.id, space.owner.id).map((row) => [row.extension_id, row]));
    const result = [];
    const instant = Date.now();
    for (const { metrics: keys, ...ext } of catalog.values()) {
      const row = grants.get(ext.id);
      const active = row?.revision === ext.revision;
      if (!active && !space.mine) continue;
      const values = active ? keys.map((key) => {
        const [label, , count] = metrics[key];
        return { key, label, value: entries.reduce((total, entry) => total + count(entry, instant), 0) };
      }) : [];
      result.push({ ...ext, active, values, approvedAt: active ? row.approved_at : null });
    }
    return result;
  };
}
