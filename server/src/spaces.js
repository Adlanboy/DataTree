import { minorStatus, protectedContactPolicy } from "./security/minors.js";
import { protectSpaceContent } from "./security/space-content.js";
import { installSubscriptions } from "./space-subscriptions.js";
import { createRepetitionFilter, rejectRepeated } from "./security/spam.js";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { limiter } from "./security/transport.js";
import { postVisibility } from "./feed-schema.js";
import { restriction } from "./moderation.js";
import { migrateSpaces } from "./space-schema.js";
import { accountPlan, commerceSandbox, plans } from "./plans.js";
import { installSpaceLive } from "./space-live.js";
import { installTransfers } from "./space-transfer.js";
import { installSpaceExtensions } from "./space-extensions.js";
import { installSpaceTools } from "./space-tools.js";

const now = () => new Date().toISOString();
const kinds = ["community", "channel", "group", "project", "team", "store"];
const shop = ["product", "service"];
const guestEntries = ["event", "job", ...shop];
const limit = 60;
const missing = (res) => res.status(404).json({ error: "Espaço ou conteúdo indisponível." });
const forbidden = (res) => res.status(403).json({ error: "Ação não permitida neste espaço." });
const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

export function installSpaces(app, {
  db, vault, auth, accounts, repetitionDelay = createRepetitionFilter(), canAccessFile, canSendMessage, notify, invalid, text, uploadDir,
}) {
  db.transaction(() => migrateSpaces(db)).immediate();
  const content = protectSpaceContent(db,vault);
  const space = db.prepare("SELECT * FROM spaces WHERE id=?");
  const person = db.prepare("SELECT * FROM users WHERE id=?");
  const named = db.prepare("SELECT * FROM users WHERE username=?");
  const people = db.prepare("SELECT user_id FROM space_people WHERE space_id=? AND state='member'");
  const membership = db.prepare("SELECT state FROM space_people WHERE space_id=? AND user_id=?");
  const join = db.prepare(`INSERT INTO space_people VALUES (?,?,?)
    ON CONFLICT(space_id,user_id) DO UPDATE SET state=excluded.state`);
  const capacity = db.prepare("SELECT COUNT(*) n FROM space_people WHERE space_id=? AND state<>'removed'");
  const entry = db.prepare("SELECT * FROM space_entries WHERE id=? AND space_id=?");
  const fileById = db.prepare("SELECT * FROM files WHERE id=?");

  const isMinor = minorStatus(db);
  const protectedContact = protectedContactPolicy(db, isMinor);
  // A shared space alone is not consent to a targeted interaction.
  const directContact = (viewer,id) => viewer !== id && protectedContact(viewer,id) === false
    ? null : contact(viewer,id);
  const canUseLocation = (id) => !isMinor(id);
  function checkCity(user,city) {
    if (city && isMinor(user)) throw invalid("A proteção de localização impede informar a cidade.");
  }
  const creator = db.prepare("SELECT 1 FROM space_creators WHERE user_id=?");
  const order = db.prepare("SELECT * FROM space_test_orders WHERE entry_id=? AND user_id=?");
  const subscriber = db.prepare("SELECT expires_at,cents FROM space_test_subscriptions WHERE space_id=? AND user_id=? AND expires_at>?");
  const blocks = db.prepare(`SELECT 1 FROM message_blocks WHERE (blocker_id=?1 AND blocked_id=?2)
    OR (blocker_id=?2 AND blocked_id=?1)`);
  const blocked = (viewer, id) => !!blocks.get({ 1: viewer, 2: id });
  function contact(viewer, id) {
    const row = person.get(id);
    if (!row || restriction(row) || blocked(viewer, id)) return null;
    return { id, name: row.name, username: row.username, publicProfile: !!row.public_profile };
  }
  function summary(row, viewer) {
    if (!row) return null;
    const owner = contact(viewer, row.owner_id);
    const state = membership.get(row.id, viewer)?.state;
    // Recheck invitations issued before a privacy change or a revocation.
    if (state === "invited" && !canSendMessage(row.owner_id, person.get(viewer))) return null;
    const published = row.public && owner?.publicProfile;
    if (!owner || state === "removed" || (!published && !state)) return null;
    return {
      id: row.id, kind: row.kind, owner, name: row.name,
      city: canUseLocation(viewer) && canUseLocation(owner.id) ? row.city : "",
      description: row.description, public: !!published, directory: !!row.directory,
      member: state === "member", invited: state === "invited", mine: viewer === owner.id,
      repository: state === "member" ? row.repository : null,
    };
  }
  function remaining(viewer, spaceId) {
    if (capacity.get(spaceId).n >= 200) throw invalid("Limite de participantes atingido.");
    if (db.prepare("SELECT count(*) n FROM space_people WHERE user_id=? AND state='member'").get(viewer).n >= 100)
      throw invalid("Cada conta pode participar de até 100 espaços.");
  }
  function notice(viewer, id, group, message) {
    if (viewer !== id && !blocked(viewer, id))
      notify(id, viewer, "message", message, "space:" + group.id);
  }
  function locate(req, res, next) {
    const current = summary(space.get(req.params.spaceId), req.user.id);
    if (!current) return missing(res);
    req.space = current;
    next();
  }
  const members = (req, res, next) => req.space.member ? next() : forbidden(res);
  const owners = (req, res, next) => req.space.mine ? next() : forbidden(res);
  const sandbox = (_req, res, next) => commerceSandbox() ? next() : missing(res);
  const root = "/api/spaces";
  const scoped = root + "/:spaceId";
  const rows = scoped + "/entries";
  const item = rows + "/:entryId";
  const isReadable = (row, viewer) => {
    if (!row || !contact(viewer, row.author_id)) return false;
    return row.kind !== "premium" || (commerceSandbox() &&
      (viewer === row.author_id || (row.author_id === space.get(row.space_id)?.owner_id &&
        subscriber.get(row.space_id, viewer, now()))));
  };
  const readablePost = (id, viewer) => {
    const post = db.prepare(`SELECT p.* FROM posts p JOIN users u ON u.id=p.author_id
      WHERE p.id=@id AND ${postVisibility} AND p.sensitive=0
      AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=@viewer AND h.post_id=p.id)`)
      .get({ viewer, id, now: now() });
    if (!post) return null;
    return { id, content: post.content.slice(0, 180) };
  };
  function serialize(row, current, viewer) {
    if (!row || (!current.member && (!current.public || !guestEntries.includes(row.kind)))) return null;
    if (current.public && ["event","job"].includes(row.kind) && viewer!==row.author_id && isMinor(row.author_id))
      return null;
    if (!current.member && ["event", "job"].includes(row.kind) &&
        ![viewer, current.owner.id, row.author_id].every(canUseLocation)) return null;
    const author = contact(viewer, row.author_id);
    if (!author || !isReadable(row, viewer)) return null;
    const {body,options} = content.open(row);
    const data = {
      id: row.id, author, kind: row.kind, text: body, createdAt: row.created_at,
      startsAt: row.starts_at, done: !!row.done,
    };
    if (row.assignee && directContact(row.author_id, row.assignee)) data.assignee = contact(viewer, row.assignee);
    if (row.origin_id) {
      const source = entry.get(row.origin_id, current.id);
      if (isReadable(source, viewer)) data.origin = { id: source.id, text: content.open(source).body.slice(0, 160) };
    }
    if (row.post_id) data.post = readablePost(row.post_id, viewer);
    if (row.kind === "poll") {
      const votes = db.prepare("SELECT choice,COUNT(*) n FROM space_votes WHERE entry_id=? GROUP BY choice").all(row.id);
      data.results = JSON.parse(options).map((label, index) =>
        ({ label, count: votes.find((v) => v.choice === index)?.n || 0 }));
      data.choice = db.prepare("SELECT choice FROM space_votes WHERE entry_id=? AND user_id=?").get(row.id, viewer)?.choice;
    }
    const file = row.file_id && fileById.get(row.file_id);
    if (shop.includes(row.kind)) {
      const purchased = commerceSandbox() && order.get(row.id, viewer);
      data.cents = row.cents;
      data.purchased = !!purchased;
      data.rating = purchased?.rating;
      if (row.kind === "service") {
        if (commerceSandbox()) {
          data.reviews = db.prepare("SELECT AVG(rating) average,COUNT(rating) count FROM space_test_orders WHERE entry_id=?").get(row.id);
        } else {
          data.reviews = db.prepare(`SELECT AVG(r.rating) average,COUNT(r.rating) count FROM space_reviews r
            JOIN users u ON u.id=r.user_id JOIN space_people m ON m.user_id=u.id AND m.space_id=?
            WHERE entry_id=? AND m.state='member' AND u.banned_at IS NULL
            AND (u.suspended_until IS NULL OR u.suspended_until<=?)`).get(current.id, row.id, now());
          data.rating = db.prepare("SELECT rating FROM space_reviews WHERE entry_id=? AND user_id=?").get(row.id, viewer)?.rating;
        }
      }
      data.available = row.kind === "service" || !!file;
      if (file && purchased && file.owner_id === author.id && file.visibility === "private")
        data.file = { name: file.original_name, downloadUrl: `/api/spaces/${current.id}/entries/${row.id}/download` };
    } else if (file && contact(viewer, file.owner_id) && canAccessFile(viewer, file)) {
      data.file = { name: file.original_name, downloadUrl: `/api/files/${file.id}/download` };
    }
    return data;
  }

  const limitWrites = limiter(60, 60000, (req) => req.user.id);
  app.use(root, noStore, auth, (req, res, next) =>
    ["GET", "HEAD"].includes(req.method) ? next() : limitWrites(req, res, next));
  const passes = installSubscriptions(app, { db, scoped, sandbox, locate, members, owners, creator, invalid, forbidden,
    valid:(claims,owner)=>accounts.valid(claims) && !!contact(claims.id,claims.id) && !!contact(claims.id,owner) });
  installSpaceTools(app, { db, valid: claims => accounts.valid(claims) && !!contact(claims.id, claims.id), root, scoped, locate, members, owners, invalid, text, summary, creator,
    contact, named, now, sandbox, accountPlan, plans, commerceSandbox, canUseLocation,
    pendingChannelOrders: user=>passes.checkout.pending(user,summary) });

  const panels = installSpaceExtensions(app, { db, scoped, locate, owners, members, now });
  const broadcast = installSpaceLive(app, { db, scoped, locate, members, owners, contact, membership, people, notice, text, invalid });
  const pendingTransfer = installTransfers(app, {
    db, scoped, accounts, locate, members, contact: directContact, notice, membership, now,
  });

  app.get(root, (req, res) => {
    const me = req.user.id;
    const q = text(req.query.q ?? "", "Busca", 100);
    const mine = db.prepare(`SELECT s.* FROM spaces s JOIN space_people p ON p.space_id=s.id
      WHERE p.user_id=? AND p.state<>'removed' ORDER BY p.state DESC, s.created_at DESC LIMIT 200`).all(me);
    const more = db.prepare(`SELECT s.* FROM spaces s WHERE public=1 AND
      NOT EXISTS (SELECT 1 FROM space_people p WHERE p.space_id=s.id AND p.user_id=?)
      AND instr(lower(name||' '||description||' '||CASE WHEN ?
        AND NOT EXISTS (SELECT 1 FROM profile_identity WHERE user_id=s.owner_id AND json_extract(policy,'$.age')='minor')
        THEN city ELSE '' END),lower(?))>0 ORDER BY created_at DESC LIMIT 80`).all(me, +canUseLocation(me), q);
    res.json([...mine, ...more].map((row) => summary(row, me)).filter(Boolean));
  });
  app.get(root + "/catalog", (req, res) => {
    const q = text(req.query.q ?? "", "Busca", 100);
    const kind = text(req.query.kind ?? "", "Tipo", 20);
    if (kind && !guestEntries.includes(kind)) throw invalid("Selecione um tipo do catálogo.");
    const cursor = text(req.query.before ?? "", "Página", 100);
    const results = [];
    const records = db.prepare(`SELECT e.* FROM space_entries e JOIN spaces s ON s.id=e.space_id
      WHERE s.public=1 AND e.kind IN ('product','service','job','event')
      AND (e.kind<>'event' OR e.starts_at>=@date) AND (e.kind<>'product' OR e.file_id IS NOT NULL)
      AND (@cursor='' OR e.id<@cursor) AND (@kind='' OR e.kind=@kind)
      AND instr(lower(e.body||' '||s.name||' '||s.city),lower(@q))>0
      ORDER BY e.id DESC`).iterate({ q, kind, cursor, date: now() });
    for (const row of records) {
      const current = summary(space.get(row.space_id), req.user.id);
      if (!current?.public || !contact(req.user.id, row.author_id) ||
          ![req.user.id, current.owner.id, row.author_id].every(canUseLocation)) continue;
      results.push({ spaceId: current.id, space: current.name, id: row.id, kind: row.kind, text: row.body.slice(0, 240),
        cents: row.cents, startsAt: row.starts_at, city: current.city });
      if (results.length > 40) break;
    }
    res.json({ items: results.slice(0, 40), next: results.length > 40 ? results[39].id : null });
  });
  app.post(root, (req, res) => {
    const me = req.user.id;
    const body = req.body || {};
    if (!kinds.includes(body.kind)) throw invalid("Escolha um tipo de espaço.");
    const name = text(body.name, "Nome", 100, { required: true });
    const description = text(body.description ?? "", "Descrição", 800);
    const city = text(body.city ?? "", "Cidade", 80);
    checkCity(me,city);
    const published = body.public === true;
    const listed = body.directory === true;
    if ((published && !req.account.public_profile) || (listed && !published))
      throw invalid("A divulgação exige perfil e espaço públicos.");
    const parent = body.parent && summary(space.get(text(body.parent, "Grupo", 100)), me);
    if (body.parent && (!parent?.mine || parent.kind !== "group" || body.kind !== "project" || published))
      return forbidden(res);
    const id = randomUUID();
    db.transaction(() => {
      remaining(me, id);
      db.prepare(`INSERT INTO spaces(id,owner_id,kind,name,description,city,public,directory,parent,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, me, body.kind, name, description, city, +published, +listed, parent?.id ?? null, now());
      join.run(id, me, "member");
      if (parent) for (const { user_id: user } of people.all(parent.id)) {
        if (user === me || !canSendMessage(me, person.get(user))) continue;
        join.run(id, user, "invited");
        notice(me, user, { id }, "convidou você para um projeto.");
      }
    }).immediate();
    res.status(201).json({ id });
  });
  app.get(scoped, locate, (req, res) => {
    const current = req.space;
    const viewer = req.user.id;
    const before = text(req.query.before ?? "", "Página", 100);
    const anchor = before && entry.get(before, current.id);
    if (before && (!anchor || !serialize(anchor, current, viewer))) return missing(res);
    const kind = text(req.query.kind ?? "", "Filtro", 20);
    const calendar = kind === "event";
    if (calendar && anchor && anchor.kind !== "event") return missing(res);
    // Both the page boundary and the sort must use the start time, including ties.
    const order = calendar ? "starts_at ASC,id ASC" : "created_at DESC,id DESC";
    const boundary = calendar ? "(starts_at,id)>(@date,@before)" : "(created_at,id)<(@date,@before)";
    const eligible = db.prepare(`SELECT * FROM space_entries WHERE space_id=@id
      AND (@member OR kind IN ('event','job','product','service'))
      AND (kind=@kind OR @kind='')
      AND (NOT @published OR kind NOT IN ('event','job') OR author_id=@viewer OR
        NOT EXISTS (SELECT 1 FROM profile_identity WHERE user_id=author_id AND json_extract(policy,'$.age')='minor'))
      AND (@before='' OR ${boundary})
      AND (kind<>'premium' OR @sub)
      AND NOT EXISTS (SELECT 1 FROM message_blocks WHERE
        (blocker_id=author_id AND blocked_id=@viewer) OR (blocker_id=@viewer AND blocked_id=author_id))
      ORDER BY ${order} LIMIT ${limit + 1}`);
    const enrolled = !!creator.get(current.owner.id);
    const offersPass = commerceSandbox() && current.member && current.kind === "channel" && enrolled;
    const subscription = offersPass && subscriber.get(current.id, viewer, now());
    const entries = eligible.all({ id: current.id, member: +current.member, published: +current.public, before, date: (calendar ? anchor?.starts_at : anchor?.created_at) ?? "",
      viewer, kind, sub: +(commerceSandbox() && (current.mine || !!subscription)) });
    const results = entries.slice(0, limit).map((row) => serialize(row, current, viewer)).filter(Boolean);
    const participants = current.member ? people.all(current.id).map((p) => contact(viewer, p.user_id)).filter(Boolean) : [];
    res.json({ ...current, extensions: panels(current, results), broadcast: broadcast(current), transfer: pendingTransfer(current, viewer), entries: results, participants, next: entries.length > limit ? results.at(-1)?.id : null,
      subscribedUntil: subscription?.expires_at, subscribedCents: subscription?.cents,
      channelCheckout: offersPass && !current.mine && !subscription ? passes.checkout.read(current.id,viewer) : undefined,
      subscriptionCents: offersPass ? passes.centsFor(current.id) : undefined, creator: enrolled });
  });
  app.post(scoped + "/invite", locate, owners, (req, res) => {
    const user = named.get(text(req.body?.username, "Usuário", 80).toLowerCase().replace(/^@/, ""));
    if (!user || !canSendMessage(req.user.id, user) || membership.get(req.space.id, user.id)?.state === "member")
      return missing(res);
    if (membership.get(req.space.id, user.id)?.state !== "invited") {
      remaining(user.id, req.space.id);
      join.run(req.space.id, user.id, "invited");
      notice(req.user.id, user.id, req.space, "convidou você para um espaço.");
    }
    res.status(204).end();
  });
  app.put(scoped + "/membership", locate, (req, res) => {
    if (!req.space.member) {
      if (req.space.invited) {
        db.transaction(() => {
          db.prepare("DELETE FROM space_people WHERE space_id=? AND user_id=?").run(req.space.id, req.user.id);
          remaining(req.user.id, req.space.id);
          join.run(req.space.id, req.user.id, "member");
        }).immediate();
      } else {
        remaining(req.user.id, req.space.id);
        join.run(req.space.id, req.user.id, "member");
      }
    }
    res.status(204).end();
  });
  app.delete(scoped + "/membership", locate, (req, res) => {
    if (req.space.mine) return forbidden(res);
    db.prepare("DELETE FROM space_people WHERE space_id=? AND user_id=?").run(req.space.id, req.user.id);
    res.status(204).end();
  });
  app.delete(scoped + "/people/:userId", locate, owners, (req, res) => {
    if (req.params.userId === req.user.id || !membership.get(req.space.id, req.params.userId)) return forbidden(res);
    join.run(req.space.id, req.params.userId, "removed");
    res.status(204).end();
  });
  app.patch(scoped, locate, owners, (req, res) => {
    const body = req.body || {};
    const name = text(body.name, "Nome", 100, { required: true });
    const description = text(body.description ?? "", "Descrição", 800);
    const city = text(body.city ?? "", "Cidade", 80);
    checkCity(req.user.id,city);
    const published = body.public === true && !!req.account.public_profile;
    if (published && !req.space.public) throw invalid("Crie um novo espaço para compartilhar publicamente.");
    db.prepare("UPDATE spaces SET name=?,description=?,city=COALESCE(?,city),public=?,directory=? WHERE id=?")
      .run(name, description, canUseLocation(req.user.id) ? city : null, +published, +(published && body.directory === true), req.space.id);
    res.status(204).end();
  });
  app.post(rows, locate, members, (req, res) => {
    const me = req.user.id;
    const group = req.space;
    const body = req.body || {};
    const { kind } = body;
    if (!["message", "task", "poll", "event", "job", "premium", ...shop].includes(kind))
      throw invalid("Tipo inválido.");
    if (!group.mine && (["store", "channel"].includes(group.kind) || shop.includes(kind) || kind === "premium"))
      return forbidden(res);
    if (shop.includes(kind) && group.kind !== "store") return forbidden(res);
    if (kind === "premium" && !(commerceSandbox() && creator.get(me) && group.kind === "channel"))
      return forbidden(res);
    if (group.public && ["event","job"].includes(kind) && isMinor(me))
      return forbidden(res);
    if (guestEntries.includes(kind) && group.public && body.sharePublicly !== true)
      throw invalid("Confirme a divulgação pública do item.");
    const key = body.requestKey == null ? null : text(body.requestKey, "Envio", 80, { required: true });

    const message = text(body.text, "Texto", 3000, { required: true });
    let starts = null, options = null, cents = null, fileId = null, postId = null, originId = null, assignee = null;
    if (kind === "event" || (kind === "task" && body.startsAt)) {
      const time = text(body.startsAt, "Data", 30);
      if (!Number.isFinite(Date.parse(time)) || !time.endsWith("Z")) throw invalid("Data inválida.");
      starts = new Date(time).toISOString();
    }
    if (kind === "poll") {
      if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 8)
        throw invalid("Inclua de duas a oito opções.");
      const labels = body.options.map((v) => text(v, "Opção", 100, { required: true }));
      if (new Set(labels.map((v) => v.toLowerCase())).size !== labels.length) throw invalid("Use opções distintas.");
      options = JSON.stringify(labels);
    }
    if (shop.includes(kind)) {
      if (!Number.isSafeInteger(body.cents) || body.cents < 1 || body.cents > 100000000)
        throw invalid("Preço inválido.");
      cents = body.cents;
    }
    if (kind === "product" || body.fileId) {
      const file = fileById.get(text(body.fileId, "Arquivo", 100));
      if (!file || file.owner_id !== me || !canAccessFile(me, file)) return missing(res);
      if (kind === "product" && (body.license !== true || file.visibility !== "private"))
        throw invalid("Escolha um arquivo privado e autorize a entrega.");
      fileId = file.id;
    }
    if (body.postId) {
      const post = readablePost(text(body.postId, "Publicação", 100), me);
      if (!post) return missing(res);
      postId = post.id;
    }
    if (kind === "task" && body.originId) {
      const source = entry.get(text(body.originId, "Mensagem", 100), group.id);
      if (source?.kind !== "message" || !isReadable(source, me)) return missing(res);
      originId = source.id;
    }
    if (kind === "task" && body.assignee) {
      assignee = text(body.assignee, "Participante", 100);
      if (!directContact(me, assignee) || membership.get(group.id, assignee)?.state !== "member") return missing(res);
    }
    const previous = key && db.prepare("SELECT * FROM space_entries WHERE author_id=? AND space_id=? AND request_key=?")
      .get(me, group.id, key);
    if (previous) {
      const saved = content.open(previous);
      const same = saved.body === message && previous.kind === kind && previous.starts_at === starts &&
        saved.options === options && previous.post_id === postId && previous.file_id === fileId &&
        previous.origin_id === originId && previous.assignee === assignee && previous.cents === cents;
      if (!same) return res.status(409).json({ error: "Esse envio já foi utilizado para outro conteúdo." });
      return res.json({ id: previous.id });
    }
    const wait = kind === "message" && repetitionDelay(me, message);
    if (wait) return rejectRepeated(res, wait);
    const id = randomUUID();
    const created = now();
    const stored = content.pack({id,space_id:group.id,author_id:me,kind,created_at:created},message,options);
    db.transaction(() => {
      db.prepare(`INSERT INTO space_entries
        (id,space_id,author_id,kind,body,starts_at,options,post_id,file_id,origin_id,assignee,cents,created_at,request_key,content_sealed)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, group.id, me, kind, stored.body, starts, stored.options, postId, fileId, originId, assignee, cents, created, key, stored.sealed);
      for (const { user_id: user } of people.all(group.id)) {
        if (user === me || (kind === "premium" && !subscriber.get(group.id, user, now()))) continue;
        notice(me, user, group, user === assignee ? "atribuiu uma tarefa a você." : "publicou no seu espaço.");
      }
    }).immediate();
    res.status(201).json({ id });
  });

  function lookup(req, res, next) {
    req.entry = entry.get(req.params.entryId, req.space.id);
    if (!isReadable(req.entry, req.user.id)) return missing(res);
    next();
  }
  app.get(item, locate, lookup, (req, res) => {
    const data = serialize(req.entry, req.space, req.user.id);
    if (!data || ![req.user.id, req.space.owner.id, req.entry.author_id].every(canUseLocation)) return missing(res);
    res.json({ ...data, spaceId: req.space.id, city: req.space.city, spaceName: req.space.name });
  });
  app.delete(item, locate, members, (req, res) => {
    const row = entry.get(req.params.entryId, req.space.id);
    if (!row || (row.author_id !== req.user.id && !req.space.mine)) return missing(res);
    db.prepare("DELETE FROM space_entries WHERE id=?").run(row.id);
    res.status(204).end();
  });
  app.put(item + "/vote", locate, members, lookup, (req, res) => {
    const row = req.entry;
    const choice = req.body?.choice;
    if (row.kind !== "poll" || !Number.isInteger(choice) || choice < 0 || choice >= JSON.parse(content.open(row).options).length)
      throw invalid("Escolha uma opção válida.");
    db.prepare(`INSERT INTO space_votes VALUES (?,?,?) ON CONFLICT(entry_id,user_id)
      DO UPDATE SET choice=excluded.choice`).run(row.id, req.user.id, choice);
    res.status(204).end();
  });
  app.put(item + "/task", locate, members, lookup, (req, res) => {
    const row = req.entry;
    if (row.kind !== "task" || !(req.space.mine || row.author_id === req.user.id ||
        (row.assignee === req.user.id && directContact(row.author_id,row.assignee)))) return forbidden(res);
    if (typeof req.body?.done !== "boolean") throw invalid("Indique se a tarefa foi concluída.");
    db.prepare("UPDATE space_entries SET done=? WHERE id=?").run(+req.body.done, row.id);
    res.status(204).end();
  });

  app.put(item + "/order", sandbox, locate, members, lookup, (req, res) => {
    const row = req.entry;
    if (req.space.mine || !shop.includes(row.kind) || (row.kind === "product" && !row.file_id)) return forbidden(res);
    db.prepare("INSERT OR IGNORE INTO space_test_orders(entry_id,user_id,cents,created_at) VALUES (?,?,?,?)")
      .run(row.id, req.user.id, row.cents, now());
    res.status(204).end();
  });
  app.put(item + "/rating", locate, members, lookup, (req, res) => {
    const { rating } = req.body || {};
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw invalid("Escolha de uma a cinco estrelas.");
    if (req.entry.kind !== "service" || req.space.mine) return forbidden(res);
    if (commerceSandbox()) {
      if (!db.prepare("UPDATE space_test_orders SET rating=? WHERE entry_id=? AND user_id=?")
        .run(rating, req.entry.id, req.user.id).changes) return forbidden(res);
    } else {
      db.prepare(`INSERT INTO space_reviews VALUES (?,?,?,?)
        ON CONFLICT(entry_id,user_id) DO UPDATE SET rating=excluded.rating,updated_at=excluded.updated_at`)
        .run(req.entry.id, req.user.id, rating, now());
    }
    res.status(204).end();
  });
  app.delete(item + "/rating", locate, members, lookup, (req, res) => {
    if (commerceSandbox())
      db.prepare("UPDATE space_test_orders SET rating=NULL WHERE entry_id=? AND user_id=?").run(req.entry.id, req.user.id);
    else db.prepare("DELETE FROM space_reviews WHERE entry_id=? AND user_id=?").run(req.entry.id, req.user.id);
    res.status(204).end();
  });
  app.get(item + "/download", sandbox, locate, members, lookup, (req, res) => {
    const row = req.entry;
    const file = row.file_id && fileById.get(row.file_id);
    if (row.kind !== "product" || !file || file.owner_id !== req.space.owner.id || file.visibility !== "private"
      || !order.get(row.id, req.user.id) || !canAccessFile(req.space.owner.id, file)) return missing(res);
    if (path.basename(file.stored_name) !== file.stored_name || !fs.existsSync(path.join(uploadDir, file.stored_name))) return missing(res);
    res.set({ "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" });
    res.type("application/octet-stream").download(file.stored_name, file.original_name, { root: uploadDir });
  });
}
