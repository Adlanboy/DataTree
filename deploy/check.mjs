// Run against a deployment you administer. No credentials or user data required.
import { performance } from "node:perf_hooks";

const origin = new URL(process.argv[2] || "http://localhost:3000");
if ((origin.protocol !== "https:" &&
    !(origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))) ||
    origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash) {
  throw new Error("Use a origem HTTPS do DataTree ou HTTP de loopback, sem credenciais, caminhos ou parâmetros.");
}

const probes = [
  ["/api/health", 200, async (res) => {
    const payload = await res.json();
    return payload.ok === true && payload.service === "datatree-api";
  }],
  ["/", 200, async (res) => res.headers.get("content-type")?.includes("text/html") &&
    res.headers.has("content-security-policy") && (await res.text()).includes("<title>DataTree</title>")],
  ["/api/me", 401, (res) => res.headers.get("cache-control")?.includes("no-store")],
];

for (const [path, status, verify] of probes) {
  const start = performance.now();
  let response, ok = false;
  try {
    response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(5000), redirect: "error" });
    ok = response.status === status && Boolean(await verify(response));
  } catch {
    // Only emit route/status/timing. Never log a failure body.
  } finally {
    if (response && !response.bodyUsed) await response.body?.cancel().catch(() => {});
  }
  console.log(JSON.stringify({ path, status: response?.status || 0, ok, ms: Math.round(performance.now() - start) }));
  if (!ok) process.exitCode = 1;
}
