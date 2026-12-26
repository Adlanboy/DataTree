import { postVisibility, mutual, unblocked } from "./feed-schema.js";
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

const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const interests = value => (value || "").split(",").map(normalize).filter(Boolean);

export function visibleNow(policy, current) {
  if (!policy) return true; // Existing opt-ins remain distance bands only.
  if (policy.age === "minor" || (policy.until && policy.until <= current)) return false;
  const time = current.slice(11,16);
  if (!policy.from || !policy.to) return true;
  return policy.from < policy.to
    ? policy.from <= time && time < policy.to
    : policy.from <= time || time < policy.to;
}

export function installNearby(app, { resumes, db, auth, invalid, restriction }) {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_users_nearby ON users(latitude)
    WHERE public_profile=1 AND show_on_map=1 AND latitude IS NOT NULL AND longitude IS NOT NULL`);
  const candidates = db.prepare(`SELECT u.id,u.username,u.name,u.role,u.city,u.latitude,u.longitude,
    u.banned_at,u.suspended_until,u.avatar_url,i.sealed,i.policy,${mutual("u.id")} AS friend
    FROM users u LEFT JOIN profile_identity i ON i.user_id=u.id
    WHERE u.public_profile=1 AND u.show_on_map=1 AND u.id<>@viewer AND ${unblocked("u.id")}
    AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL AND u.latitude BETWEEN @min AND @max`);
  const profile = db.prepare("SELECT sealed,policy FROM profile_identity WHERE user_id=?");
  const searches = new Map();
  function permission(req, res, next) {
    res.set("Cache-Control", "private, no-store");
    const own = profile.get(req.user.id);
    if (own && JSON.parse(own.policy).age === "minor")
      return res.status(403).json({ error: "Descoberta por localização desativada para menores." });
    req.interests = own ? interests(resumes.open(req.user.id,own.sealed).interests) : [];
    // Store counters only, never coordinates or search terms.
    const time = Date.now();
    const key = req.user.id;
    if (searches.size >= 4096) {
      for (const [k, budget] of searches) if (budget.reset <= time) searches.delete(k);
    }
    const budget = searches.get(key);
    if ((!budget && searches.size >= 4096) || (budget?.reset > time && budget.count >= 15))
      return res.status(429).json({ error: "Muitas buscas seguidas. Aguarde um minuto." });
    if (!budget || budget.reset <= time) searches.set(key, { count: 1, reset: time + 60000 });
    else budget.count++;
    next();
  }

  function results(req, origin, rich = false, city = "") {
    const people = [];
    const viewer = req.user.id;
    const now = new Date().toISOString();
    const cityKey = normalize(city);
    // Pre-filter on latitude only, so results across the antimeridian are not lost.
    const rows = candidates.iterate({ viewer, min: origin ? origin.latitude - 0.55 : -90, max: origin ? origin.latitude + 0.55 : 90 });
    for (const row of rows) {
      const policy = row.policy && JSON.parse(row.policy);
      if (!valid(row.latitude, row.longitude) || restriction(row) || !visibleNow(policy,now) ||
          (policy?.audience === "friends" && !row.friend)) continue;
      const marker = policy?.age === "adult" && policy.marker;
      if (cityKey && (!marker || !normalize(row.city || "").includes(cityKey))) continue;
      const region = area(row.latitude, row.longitude);
      const km = origin && approximateKm(origin,region);
      const withinKm = origin ? bands.find((max) => km <= max) : null;
      if (withinKm === undefined) continue;
      const person = { id: row.id, name: row.name, username: row.username, role: row.role, withinKm };
      if (rich) {
        const resume = row.sealed ? resumes.open(row.id,row.sealed) : {};
        person.kind = resume.kind || "personal";
        person.interests = resume.interests || "";
        person.common = interests(person.interests).filter(i => req.interests.includes(i)).length;
        if (marker) {
          person.region = region;
          // Third-party avatars could track viewers. Load DataTree images only.
          if (/^\/api\/avatars\/[0-9a-f]{32}$/.test(row.avatar_url)) person.avatarUrl = row.avatar_url;
        }
      }
      people.push(person);
      // Bound memory even for dense regions.
      if (people.length >= 2 * resultLimit) {
        people.sort(sortPeople);
        people.length = resultLimit + 1;
      }
    }
    function sortPeople(a,b) {
      return a.withinKm - b.withinKm || (b.common || 0) - (a.common || 0) || collator.compare(a.username,b.username);
    }
    people.sort(sortPeople);
    const result = { people: people.slice(0,resultLimit), truncated: people.length > resultLimit, needsLocation: false };
    if (rich) result.region = origin ?? people[0]?.region ?? null;
    if (cityKey) {
      // Reuse the feed's visibility policy. Only publicly labeled places are searched.
      result.places = db.prepare(`SELECT p.id,p.place,u.username FROM posts p JOIN users u ON u.id=p.author_id
        WHERE p.place<>'' AND instr(lower(p.place),lower(@city))>0 AND ${postVisibility}
        AND p.sensitive=0 AND p.story_until IS NULL
        AND NOT EXISTS (SELECT 1 FROM profile_identity i WHERE i.user_id=p.author_id AND json_extract(i.policy,'$.age')='minor')
        AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=@viewer AND h.post_id=p.id)
        ORDER BY p.created_at DESC LIMIT 12`).all({ viewer, now, city });
    }
    return result;
  }

  app.get("/api/map", auth, permission, (req, res) => {
    const { latitude, longitude } = req.account;
    res.json(valid(latitude, longitude) ? results(req, area(latitude,longitude))
      : { people: [], truncated: false, needsLocation: true });
  });
  app.post(["/api/map/nearby","/api/map/discover"], auth, permission, (req, res) => {
    const { latitude, longitude, city } = req.body || {};
    const rich = req.path.endsWith("/discover");
    if (rich && city !== undefined) {
      if (typeof city !== "string" || normalize(city).length < 2 || city.length > 100)
        throw invalid("Informe uma cidade ou região.");
      return res.json(results(req, null, true, city.trim()));
    }
    if (!valid(latitude, longitude)) throw invalid("A região informada não é válida.");
    res.json(results(req, area(latitude, longitude), rich));
  });
}
