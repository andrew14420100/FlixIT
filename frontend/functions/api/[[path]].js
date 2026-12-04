// Cloudflare Pages Function: inoltra /api/* al backend su Render, sullo stesso dominio del sito.
// Così il frontend continua a usare indirizzi relativi (/api/...) e non servono modifiche al codice.
// Variabile da impostare in Cloudflare Pages: BACKEND_ORIGIN = https://<servizio>.onrender.com
//
// Cache vicino al visitatore per i dati pubblici del catalogo (solo GET anonime, solo gli indirizzi
// elencati sotto). Ogni voce resta «fresca» per pochi secondi; dopo, per un po', si risponde subito con
// la copia precedente e intanto se ne chiede una nuova a Render. Così la home e le schede non aspettano
// il viaggio fino a Francoforte e una modifica fatta in Admin si vede alla richiesta successiva.

// [percorso, secondi «freschi», secondi in cui si può ancora servire la copia precedente]
export const EDGE_RULES = [
  [/^\/api\/public\/home-bootstrap(?:-fast)?$/, 15, 600],
  [/^\/api\/public\/hero$/, 15, 600],
  [/^\/api\/public\/(?:sections|sections\/data|menu|available-sections|platforms|platforms\/pages|uhd-titles|top10|top10-italia|flixit-top10|archive|archive\/options|search)$/, 60, 900],
  [/^\/api\/public\/(?:homepage|tmdb|coming-streaming|platform|seo|seo-platform|official-artwork|media-assets|tv|videos)\//, 120, 3600],
];

const STORED_AT = "x-dg-stored-at";

export function edgeRule(request) {
  if (request.method !== "GET") return null;
  const headers = request.headers;
  // Richieste con un'identità (account o ospite) non passano dalla cache condivisa.
  if (headers.get("authorization") || headers.get("cookie")) return null;
  for (const name of headers.keys()) if (name.startsWith("x-flixit")) return null;
  const { pathname } = new URL(request.url);
  for (const [pattern, fresh, stale] of EDGE_RULES) {
    if (pattern.test(pathname)) return { fresh, stale };
  }
  return null;
}

function forward(request, env, origin) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");
  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  return fetch(origin + url.pathname + url.search, init);
}

async function cacheable(res, pathname) {
  if (res.status !== 200 || res.headers.has("set-cookie")) return false;
  const control = String(res.headers.get("cache-control") || "").toLowerCase();
  if (/no-store|private/.test(control)) return false;
  // La playlist video ancora in calcolo cambia tra pochi secondi: non si conserva.
  if (pathname.startsWith("/api/public/videos/")) {
    const text = await res.clone().text();
    if (/"pending"\s*:\s*true/.test(text)) return false;
  }
  return true;
}

async function store(cache, key, res, rule, pathname) {
  if (!(await cacheable(res, pathname))) return;
  const copy = new Response(res.clone().body, res);
  copy.headers.set(STORED_AT, String(Date.now()));
  // Durata nella cache di Cloudflare: fresca + utilizzabile mentre si aggiorna.
  copy.headers.set("cache-control", `public, max-age=${rule.fresh + rule.stale}`);
  await cache.put(key, copy);
}

function toClient(res, state) {
  const out = new Response(res.body, res);
  const age = Number(res.headers.get(STORED_AT) || 0);
  out.headers.delete(STORED_AT);
  // Il browser segue le regole del backend, non quelle della cache condivisa.
  out.headers.set("cache-control", res.headers.get("x-dg-origin-cache-control") || "no-cache");
  out.headers.delete("x-dg-origin-cache-control");
  out.headers.set("x-dg-edge", state);
  if (age) out.headers.set("age", String(Math.max(0, Math.round((Date.now() - age) / 1000))));
  return out;
}

export async function onRequest({ request, env, waitUntil }) {
  const origin = String(env.BACKEND_ORIGIN || "").replace(/\/+$/, "");
  if (!origin) return new Response("BACKEND_ORIGIN non configurato", { status: 500 });

  const rule = edgeRule(request);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (!rule || !cache) {
    const res = await forward(request, env, origin);
    return new Response(res.body, res);
  }

  const { pathname } = new URL(request.url);
  const key = new Request(request.url, { method: "GET" });
  const refresh = async () => {
    const res = await forward(request, env, origin);
    const kept = new Response(res.body, res);
    kept.headers.set("x-dg-origin-cache-control", res.headers.get("cache-control") || "no-cache");
    try { await store(cache, key, kept, rule, pathname); } catch {}
    return kept;
  };

  const hit = await cache.match(key);
  if (hit) {
    const age = (Date.now() - Number(hit.headers.get(STORED_AT) || 0)) / 1000;
    if (age < rule.fresh) return toClient(hit, "HIT");
    if (age < rule.fresh + rule.stale) {
      const later = refresh().catch(() => undefined);
      if (typeof waitUntil === "function") waitUntil(later);
      return toClient(hit, "STALE");
    }
  }
  const fresh = await refresh();
  return toClient(fresh, "MISS");
}
