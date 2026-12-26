import { randomUUID } from "node:crypto";

export function installTransfers(app, {
  db, scoped, accounts, locate, members, contact, notice, membership, now,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS space_transfers (
      space_id TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
      id TEXT NOT NULL UNIQUE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      CHECK(owner_id<>recipient)
    );
    CREATE TABLE IF NOT EXISTS space_ownership_log (
      id TEXT PRIMARY KEY,
      space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
      previous TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient TEXT REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS transfer_left AFTER DELETE ON space_people
      BEGIN DELETE FROM space_transfers WHERE space_id=OLD.space_id AND recipient=OLD.user_id; END;
    CREATE TRIGGER IF NOT EXISTS transfer_removed AFTER UPDATE OF state ON space_people
      WHEN NEW.state<>'member'
      BEGIN DELETE FROM space_transfers WHERE space_id=NEW.space_id AND recipient=NEW.user_id; END;
    CREATE TRIGGER IF NOT EXISTS transfer_blocked AFTER INSERT ON message_blocks
      BEGIN DELETE FROM space_transfers WHERE
        (owner_id=NEW.blocker_id AND recipient=NEW.blocked_id) OR
        (owner_id=NEW.blocked_id AND recipient=NEW.blocker_id); END;
  `);
  const path = scoped + "/transfer";
  const active = db.prepare("SELECT * FROM space_transfers WHERE space_id=? AND owner_id=? AND expires_at>?");
  const clear = db.prepare("DELETE FROM space_transfers WHERE id=?");
  const unavailable = (res) => res.status(409).json({ error: "Transferência indisponível. Atualize o espaço." });
  const proof = [accounts.strict, accounts.confirm];
  const validTarget = (space, userId) => {
    if (!userId || userId === space.owner.id || membership.get(space.id, userId)?.state !== "member")
      return null;
    const person = contact(space.owner.id, userId);
    return person && (!space.public || person.publicProfile) ? person : null;
  };
  function pending(space, viewer) {
    const row = active.get(space.id, space.owner.id, now());
    if (!row || (viewer !== row.owner_id && viewer !== row.recipient)) return null;
    const recipient = validTarget(space, row.recipient);
    return recipient ? { id: row.id, recipient, expiresAt: row.expires_at } : null;
  }
  // Strict confirmation can await bcrypt. Re-read the space and membership afterwards.
  app.post(path, ...proof, locate, members, (req, res) => {
    const group = req.space;
    const user = req.body?.recipient;
    if (!group.mine || typeof user !== "string" || !validTarget(group, user)) return unavailable(res);
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 86400000).toISOString();
    db.transaction(() => {
      db.prepare(`INSERT INTO space_transfers VALUES (?,?,?,?,?) ON CONFLICT(space_id)
        DO UPDATE SET id=excluded.id,owner_id=excluded.owner_id,recipient=excluded.recipient,expires_at=excluded.expires_at`)
        .run(group.id, id, req.user.id, user, expiresAt);
      notice(req.user.id, user, group, "propôs transferir um espaço para você.");
    }).immediate();
    res.status(201).json({ id, expiresAt });
  });
  app.delete(path + "/:proposal", locate, members, (req, res) => {
    const row = pending(req.space, req.user.id);
    if (!row || row.id !== req.params.proposal) return unavailable(res);
    clear.run(row.id);
    res.status(204).end();
  });
  app.put(path + "/:proposal", ...proof, locate, members, (req, res) => {
    const group = req.space;
    const user = req.user.id;
    const accepted = db.transaction(() => {
      const row = pending(group, user);
      if (!row || row.id !== req.params.proposal || row.recipient.id !== user ||
          req.body?.accept !== true || group.mine) return false;
      const result = db.prepare("UPDATE spaces SET owner_id=?, directory=0, repository=NULL WHERE id=? AND owner_id=?")
        .run(user, group.id, group.owner.id);
      if (!result.changes) return false;
      clear.run(row.id);
      db.prepare("DELETE FROM space_people WHERE space_id=? AND state='invited'").run(group.id);
      db.prepare("DELETE FROM space_test_subscriptions WHERE space_id=?").run(group.id);
      // A transfer never includes licenses for the former owner's private library.
      db.prepare("UPDATE space_entries SET file_id=NULL WHERE space_id=? AND kind='product'").run(group.id);
      db.prepare("INSERT INTO space_ownership_log VALUES (?,?,?,?,?)")
        .run(row.id, group.id, group.owner.id, user, now());
      notice(user, group.owner.id, group, "aceitou a propriedade do espaço.");
      return true;
    }).immediate();
    if (!accepted) return unavailable(res);
    res.status(204).end();
  });
  return pending;
}
