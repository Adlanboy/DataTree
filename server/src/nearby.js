const earthRadiusKm = 6371;
const grid = 20; // 0.05 degree cells, roughly 5.6 km north-south.
const bands = [5, 15, 50];
const resultLimit = 36;
const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });

const toRadians = (degrees) => degrees * Math.PI / 180;
const area = (latitude, longitude) => ({
  latitude: Math.round(latitude * grid) / grid,
  longitude: Math.round(longitude * grid) / grid,
});
const valid = (latitude, longitude) => (
  Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
  Number.isFinite(longitude) && Math.abs(longitude) <= 180
);

function approximateKm(a, b) {
  const latDelta = toRadians(b.latitude - a.latitude);
  const lonDelta = toRadians(b.longitude - a.longitude);
  const h = Math.sin(latDelta / 2) ** 2 + Math.cos(toRadians(a.latitude)) *
    Math.cos(toRadians(b.latitude)) * Math.sin(lonDelta / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

export function installNearby(app, { db, auth, invalid, restriction }) {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_users_nearby ON users(latitude)
    WHERE public_profile=1 AND show_on_map=1 AND latitude IS NOT NULL AND longitude IS NOT NULL`);
  const candidates = db.prepare(`SELECT id,username,name,role,latitude,longitude,banned_at,suspended_until
    FROM users WHERE public_profile=1 AND show_on_map=1 AND id<>?
    AND latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN ? AND ?`);

  function results(viewer, latitude, longitude) {
    const origin = area(latitude, longitude);
    // Pre-filter on latitude only, so results across the antimeridian are not lost.
    const rows = candidates.all(viewer, origin.latitude - 0.55, origin.latitude + 0.55);
    const people = [];
    for (const row of rows) {
      if (!valid(row.latitude, row.longitude) || restriction(row)) continue;
      const km = approximateKm(origin, area(row.latitude, row.longitude));
      const withinKm = bands.find((maximum) => km <= maximum);
      if (withinKm !== undefined) {
        people.push({ id: row.id, name: row.name, username: row.username, role: row.role, withinKm });
      }
    }
    // Never use fine-grained distance to rank people within the same band.
    people.sort((a, b) => a.withinKm - b.withinKm || collator.compare(a.username, b.username));
    return { people: people.slice(0, resultLimit), truncated: people.length > resultLimit, needsLocation: false };
  }

  app.get("/api/map", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { latitude, longitude } = req.account;
    res.json(valid(latitude, longitude) ? results(req.user.id, latitude, longitude)
      : { people: [], truncated: false, needsLocation: true });
  });
  app.post("/api/map/nearby", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { latitude, longitude } = req.body || {};
    if (!valid(latitude, longitude)) throw invalid("A região informada não é válida.");
    res.json(results(req.user.id, latitude, longitude));
  });
}
