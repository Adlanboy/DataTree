// Entitlements from the local checkout never apply outside an explicit test environment.
export const commerceSandbox = () =>
  ["development", "test"].includes(process.env.NODE_ENV) &&
  process.env.DATATREE_COMMERCE_SANDBOX === "1";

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
  )`);
}

export function accountPlan(db, userId) {
  const row = commerceSandbox() && db.prepare("SELECT * FROM test_plans WHERE user_id=?").get(userId);
  const plan = row?.plan || "free";
  const extraGiB = row?.extra_gib || 0;
  return { plan, extraGiB, limit: plans[plan].bytes + extraGiB * GiB };
}

export function storageLimit(db, userId) {
  return accountPlan(db, userId).limit;
}
