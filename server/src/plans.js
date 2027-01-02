// Entitlements from the local checkout never apply outside an explicit test environment.
export const commerceSandbox = (env = process.env) =>
  ["development", "test"].includes(env.NODE_ENV) &&
  env.DATATREE_COMMERCE_SANDBOX === "1";

const GiB = 1024 ** 3;
export const plans = Object.freeze({
  free: { name: "Gratuito", bytes: GiB },
  plus: { name: "DataTree Plus", bytes: 10 * GiB },
  business: { name: "Empresarial", bytes: 50 * GiB },
});

export function migratePlans(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS test_plans (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL CHECK(plan IN ('free','plus','business')),
    extra_gib INTEGER NOT NULL CHECK(extra_gib IN (0,5,20)),
    changed_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stripe_test_orders (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    id TEXT UNIQUE NOT NULL, plan TEXT NOT NULL CHECK(plan IN ('free','plus','business')),
    extra_gib INTEGER NOT NULL CHECK(extra_gib IN (0,5,20)), cents INTEGER NOT NULL,
    deadline INTEGER NOT NULL, session TEXT UNIQUE, paid INTEGER NOT NULL DEFAULT 0
  )`);
}

export function accountPlan(db, userId) {
  const row = commerceSandbox() && (process.env.DATATREE_STRIPE_TEST_KEY
    ? db.prepare("SELECT plan,extra_gib FROM stripe_test_orders WHERE user_id=? AND paid=1 AND deadline>?").get(userId,Date.now())
    : db.prepare("SELECT * FROM test_plans WHERE user_id=?").get(userId));
  const plan = row?.plan || "free";
  const extraGiB = row?.extra_gib || 0;
  return { plan, extraGiB, limit: plans[plan].bytes + extraGiB * GiB };
}

export function storageLimit(db, userId) {
  return accountPlan(db, userId).limit;
}
