import {randomUUID} from "node:crypto";
import {commerceSandbox} from "./plans.js";
import {stripeTestConfig,retrieveTestSession} from "./stripe-checkout.js";
import {limiter} from "./security/transport.js";

export function migrateChannelCheckout(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channel_test_orders (
    space_id TEXT NOT NULL REFERENCES space_test_prices(space_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL, creator_id TEXT NOT NULL REFERENCES space_creators(user_id) ON DELETE CASCADE,
    id TEXT NOT NULL UNIQUE, cents INTEGER NOT NULL CHECK(cents BETWEEN 500 AND 1000000),
    deadline INTEGER NOT NULL, session TEXT UNIQUE,
    PRIMARY KEY(space_id,user_id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_people(space_id,user_id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS drop_pass_offer AFTER UPDATE OF cents ON space_test_prices
    WHEN NEW.cents<>OLD.cents BEGIN DELETE FROM channel_test_orders WHERE space_id=NEW.space_id; END;
  CREATE TRIGGER IF NOT EXISTS drop_pass_membership AFTER UPDATE OF state ON space_people
    WHEN NEW.state<>'member' BEGIN DELETE FROM channel_test_orders WHERE space_id=NEW.space_id AND user_id=NEW.user_id; END;
  CREATE TRIGGER IF NOT EXISTS drop_pass_block AFTER INSERT ON message_blocks BEGIN
    DELETE FROM channel_test_orders WHERE
      (user_id=NEW.blocker_id AND creator_id=NEW.blocked_id) OR
      (user_id=NEW.blocked_id AND creator_id=NEW.blocker_id);
  END;`);
}

// An explicit, non-renewing sandbox order. No external request until the
// participant reviews the offer and explicitly asks for a Stripe test link.
export function channelCheckout(app,{db,route,guards,valid,activate,eligible}) {
  const enabled=process.env.DATATREE_STRIPE_CREATOR_PASSES==="1" && commerceSandbox();
  const config=enabled && stripeTestConfig();
  if (enabled && !config) throw Error("O checkout de canais exige configuração Stripe de teste.");
  const endpoint=route+"/checkout/:order";
  const active=db.prepare("SELECT * FROM channel_test_orders WHERE space_id=? AND user_id=? AND deadline>?");
  const remove=db.prepare("DELETE FROM channel_test_orders WHERE space_id=? AND user_id=? AND id=?");
  const current=(space,user)=>active.get(space,user,Date.now());
  const conflict=res=>res.status(409).json({error:"O pedido mudou ou expirou. Reabra o canal."});
  const rate=limiter(10,60000,req=>req.user.id);
  const requireConfig=(_req,res,next)=>config ? next() : res.sendStatus(404);
  const confirm=db.transaction((order,session)=>{
    const {space_id:space,user_id:user,creator_id:owner,cents,id}=order;
    const row=current(space,user);
    if (row?.id!==id || row.session!==order.session || !eligible(space,owner,user,cents)) return false;
    if (session.paid) {
      activate(space,user,cents);
      remove.run(space,user,id);
    } else if (!row.session) {
      db.prepare("UPDATE channel_test_orders SET session=?,deadline=? WHERE id=?").run(session.session,session.deadline,id);
    }
    return true;
  });
  app.post(endpoint+"/verify",...guards,requireConfig,rate,async(req,res)=>{
    const order=current(req.space.id,req.user.id);
    if (!order || order.id!==req.params.order || order.creator_id!==req.space.owner.id ||
        !eligible(order.space_id,order.creator_id,order.user_id,order.cents)) return conflict(res);
    let session;
    try { session=await retrieveTestSession(config,order,"Teste DataTree · acesso a canal por 30 dias"); }
    catch {return res.status(503).json({error:"Checkout de teste indisponível. Verifique novamente ou cancele."});}
    if (!commerceSandbox() || !valid(req.user,order.creator_id)) return res.sendStatus(403);
    if (!confirm.immediate(order,session)) return conflict(res);
    if (session.paid) return res.sendStatus(204);
    res.json({url:session.url,id:order.id});
  });
  app.delete(endpoint,...guards,requireConfig,(req,res)=>{
    remove.run(req.space.id,req.user.id,req.params.order);
    res.sendStatus(204);
  });
  return {
    enabled,
    start(space,owner,user,cents) {
      if (cents<500 || current(space,user)) return false;
      db.prepare("DELETE FROM channel_test_orders WHERE space_id=? AND user_id=?").run(space,user);
      db.prepare(`INSERT INTO channel_test_orders(space_id,creator_id,user_id,cents,id,deadline)
        VALUES(?,?,?,?,?,?)`).run(space,owner,user,cents,randomUUID(),Date.now()+3600000);
      return true;
    },
    read(space,user) {
      if (!enabled) return undefined;
      const row=current(space,user);
      return {order:row && {id:row.id,cents:row.cents,deadline:row.deadline,started:!!row.session}};
    },
  };
}
