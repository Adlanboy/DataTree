import {channelCheckout,migrateChannelCheckout} from "./channel-checkout.js";
// Test-only channel passes are independent of plan checkout and never initiate a charge.
export function migrateSubscriptions(db) {
  if (!db.pragma("table_info(space_test_subscriptions)").some(column => column.name === "cents")) {
    db.exec("ALTER TABLE space_test_subscriptions ADD COLUMN cents INTEGER NOT NULL DEFAULT 0 CHECK(cents BETWEEN 0 AND 1000000)");
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS passes_by_user ON space_test_subscriptions(user_id,expires_at,space_id);
    CREATE TABLE IF NOT EXISTS space_test_prices (
      space_id TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
      cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 1000000)
    );
    CREATE TRIGGER IF NOT EXISTS clear_creator_prices AFTER DELETE ON space_creators
    BEGIN DELETE FROM space_test_prices WHERE space_id IN (SELECT id FROM spaces WHERE owner_id=OLD.user_id); END;
    CREATE TRIGGER IF NOT EXISTS clear_channel_price AFTER UPDATE OF owner_id ON spaces
    WHEN NEW.owner_id<>OLD.owner_id
    BEGIN DELETE FROM space_test_prices WHERE space_id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS cancel_pass_on_exit AFTER DELETE ON space_people
    BEGIN DELETE FROM space_test_subscriptions WHERE space_id=OLD.space_id AND user_id=OLD.user_id; END;
    CREATE TRIGGER IF NOT EXISTS cancel_pass_on_removal AFTER UPDATE OF state ON space_people
    WHEN NEW.state<>'member'
    BEGIN DELETE FROM space_test_subscriptions WHERE space_id=NEW.space_id AND user_id=NEW.user_id; END;
    CREATE TRIGGER IF NOT EXISTS cancel_pass_on_block AFTER INSERT ON message_blocks
    BEGIN
      DELETE FROM space_test_subscriptions WHERE user_id=NEW.blocker_id AND space_id IN
        (SELECT id FROM spaces WHERE owner_id=NEW.blocked_id);
      DELETE FROM space_test_subscriptions WHERE user_id=NEW.blocked_id AND space_id IN
        (SELECT id FROM spaces WHERE owner_id=NEW.blocker_id);
    END;
    DELETE FROM space_test_subscriptions AS s
      WHERE NOT EXISTS (SELECT 1 FROM space_people p WHERE p.space_id=s.space_id AND p.user_id=s.user_id AND p.state='member')
      OR EXISTS (SELECT 1 FROM spaces c JOIN message_blocks b ON
        (b.blocker_id=c.owner_id AND b.blocked_id=s.user_id) OR (b.blocked_id=c.owner_id AND b.blocker_id=s.user_id)
        WHERE c.id=s.space_id);
  `);
  migrateChannelCheckout(db);
}

export function installSubscriptions(app, { db, scoped, sandbox, locate, members, owners, creator, invalid, forbidden, valid }) {
  const price = db.prepare("SELECT cents FROM space_test_prices WHERE space_id=?");
  const centsFor = (id) => price.get(id)?.cents ?? 0;
  const route = scoped + "/subscription";
  const channel = (req, res, next) =>
    req.space.kind === "channel" && creator.get(req.space.owner.id) ? next() : forbidden(res);

  app.put(route + "/price", sandbox, locate, members, owners, channel, (req, res) => {
    const cents = req.body?.cents;
    if (!Number.isSafeInteger(cents) || cents < 0 || cents > 1_000_000)
      throw invalid("Informe um preço de teste entre R$ 0 e R$ 10.000.");
    if (checkout.enabled && cents>0 && cents<500) throw invalid("Para o checkout de teste, escolha zero ou pelo menos R$ 5.");
    db.prepare(`INSERT INTO space_test_prices(space_id,cents) VALUES (?,?)
      ON CONFLICT(space_id) DO UPDATE SET cents=excluded.cents`).run(req.space.id, cents);
    res.status(204).end();
  });

  const activate = db.prepare(`INSERT INTO space_test_subscriptions(space_id,user_id,cents,expires_at)
    VALUES (@id,@user,@cents,@expires)
    ON CONFLICT(space_id,user_id) DO UPDATE SET expires_at=excluded.expires_at,cents=excluded.cents
    WHERE expires_at<=@now`);
  const available = db.prepare(`SELECT 1 FROM spaces s JOIN space_creators c ON c.user_id=s.owner_id
    JOIN space_people p ON p.space_id=s.id WHERE s.id=? AND s.owner_id=? AND p.user_id=? AND p.state='member'
    AND NOT EXISTS (SELECT 1 FROM message_blocks WHERE (blocker_id=p.user_id AND blocked_id=s.owner_id)
      OR (blocked_id=p.user_id AND blocker_id=s.owner_id))`);
  const eligible=(id,owner,user,cents)=>!!available.get(id,owner,user) && cents===centsFor(id);
  function grant(id,user,cents) {
    const time = Date.now();
    activate.run({ id, user, cents, now: new Date(time).toISOString(),
      expires: new Date(time + 30 * 86_400_000).toISOString() });
  }
  const checkout=channelCheckout(app,{db,route,guards:[sandbox,locate,members,channel],valid,activate:grant,eligible});
  const active=db.prepare("SELECT 1 FROM space_test_subscriptions WHERE space_id=? AND user_id=? AND expires_at>?");
  const accept = db.transaction((id,owner,user,cents)=>{
    if (!eligible(id,owner,user,cents)) return false;
    if (checkout.enabled && cents>0) {
      if (active.get(id,user,new Date().toISOString())) return false;
      return checkout.start(id,owner,user,cents);
    }
    grant(id,user,cents);
    return true;
  });
  app.put(route, sandbox, locate, members, channel, (req, res) => {
    const { id, mine, owner } = req.space;
    if (mine) return forbidden(res);
    // Old clients without a price may still accept free passes.
    const { cents = 0, creatorId } = req.body ?? {};
    if (((cents !== 0 || creatorId !== undefined) && creatorId !== owner.id) ||
        !accept.immediate(id, owner.id, req.user.id, cents))
      return res.status(409).json({ error: "A oferta mudou. Reabra o canal para conferir o preço de teste." });
    res.status(204).end();
  });
  app.delete(route, sandbox, locate, members, (req, res) => {
    // A second device might have replaced the pass after the panel was opened.
    // Older clients send no body and retain the original cancellation contract.
    const cancelled=db.transaction(()=>{
      const expected=req.body;
      if (expected && Object.keys(expected).length) {
        const row=db.prepare("SELECT expires_at,cents FROM space_test_subscriptions WHERE space_id=? AND user_id=?")
          .get(req.space.id,req.user.id);
        if (!row || row.expires_at!==expected.expiresAt || row.cents!==expected.cents) return false;
      }
      db.prepare("DELETE FROM channel_test_orders WHERE space_id=? AND user_id=?").run(req.space.id, req.user.id);
      db.prepare("DELETE FROM space_test_subscriptions WHERE space_id=? AND user_id=?").run(req.space.id, req.user.id);
      return true;
    }).immediate();
    if (!cancelled) return res.status(409).json({error:"A assinatura mudou. Reabra o canal antes de cancelar."});
    res.status(204).end();
  });
  return {centsFor,checkout};
}
