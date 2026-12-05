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
  // Video YouTube collegati a «Guarda»: si invalidano da soli quando l'admin li cambia.
  [/^\/api\/public\/watch-video\//, 60, 600],
  // Ponte verso TMDB: risposte pubbliche, uguali per tutti.
  [/^\/api\/tmdb\//, 600, 3600],
  [/^\/api\/public\/(?:homepage|tmdb|coming-streaming|platform|seo|seo-platform|official-artwork|media-assets|tv|videos)\//, 120, 3600],
];

const STORED_AT = "x-dg-stored-at";
const refreshing = new Map();
// Parametri che potrebbero identificare una persona: con questi la richiesta non usa la cache condivisa.
const PERSONAL_PARAM = /^(?:user|user_id|uid|guest|guest_id|token|access_token|session|email|profile|account)$/i;

export function edgeRule(request) {
  if (request.method !== "GET") return null;
  const headers = request.headers;
  // Richieste con un'identità (account o ospite) non passano dalla cache condivisa.
  if (headers.get("authorization") || headers.get("cookie")) return null;
  for (const name of headers.keys()) if (name.startsWith("x-flixit")) return null;
  const { pathname, searchParams } = new URL(request.url);
  for (const key of searchParams.keys()) if (PERSONAL_PARAM.test(key)) return null;
  for (const [pattern, fresh, stale] of EDGE_RULES) {
    if (pattern.test(pathname)) return { fresh, stale };
  }
  return null;
}

// Oltre questo tempo una lettura senza copia di riserva risponde 503 JSON invece di restare appesa
// (un avvio a freddo di Render Free supera il minuto; il browser riprova con il proprio backoff).
const GET_TIMEOUT_MS = 25000;

export function serviceUnavailable(reason, retryAfter = 20) {
  const detail = reason === "timeout" ? "Il server non ha risposto in tempo" : "Il server si sta avviando";
  return new Response(JSON.stringify({ detail, code: reason === "timeout" ? "backend_timeout" : "backend_starting" }), {
    status: 503,
    headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": String(retryAfter) },
  });
}

// Render, durante un avvio o un riavvio, risponde con una pagina HTML («Application loading»).
// Per il frontend /api/* deve restare JSON: un HTML con stato 5xx diventa un 503 JSON leggibile.
export function normalizeOriginError(res) {
  if (res.status < 500) return res;
  const type = String(res.headers.get("content-type") || "").toLowerCase();
  if (type.includes("application/json")) return res;
  return serviceUnavailable("starting");
}

async function forward(request, env, origin) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");
  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  let timer = null;
  if (request.method === "GET" || request.method === "HEAD") {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), GET_TIMEOUT_MS);
    init.signal = controller.signal;
  }
  try {
    return normalizeOriginError(await fetch(origin + url.pathname + url.search, init));
  } catch (error) {
    if (error && error.name === "AbortError") return serviceUnavailable("timeout");
    return serviceUnavailable("starting");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function isEmptyPayload(text) {
  let data;
  try { data = JSON.parse(text); } catch { return false; }
  if (data == null) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data !== "object") return false;
  if (!Object.keys(data).length) return true;
  if (data.pending === true || data.warming === true || data.refresh_pending === true) return true;
  return ["rows", "items", "results", "cards", "titles"].some((key) => Array.isArray(data[key]) && data[key].length === 0);
}

async function cacheable(res, pathname) {
  if (res.status !== 200 || res.headers.has("set-cookie")) return false;
  const control = String(res.headers.get("cache-control") || "").toLowerCase();
  if (/no-store|no-cache|private/.test(control)) return false;
  // Una risposta che dichiara di cambiare con l'utente non è condivisibile.
  if (/\*|authorization|cookie/i.test(String(res.headers.get("vary") || ""))) return false;
  // Risposte piccole: si guarda se sono «vuote» (backend appena avviato, catalogo ancora in calcolo,
  // playlist in calcolo). Una risposta vuota in cache mostrerebbe pagine vuote anche dopo che il
  // backend è pronto. Le risposte grandi non sono vuote e non si analizzano (limite di CPU della funzione).
  const length = Number(res.headers.get("content-length") || 0);
  if (!length || length < 4096) {
    const text = await res.clone().text();
    if (text.length < 4096 && isEmptyPayload(text)) return false;
  }
  if (pathname.startsWith("/api/public/videos/")) {
    const text = await res.clone().text();
    if (/"pending"\s*:\s*true/.test(text)) return false;
  }
  return true;
}

// Ultima risposta valida di ogni indirizzo, tenuta 24 ore e usata solo se il backend non risponde,
// risponde con un errore o restituisce dati vuoti (per esempio durante un riavvio su Render).
const LAST_GOOD_SECONDS = 86400;
const ORIGIN_TIMEOUT_MS = 4000;

function lastGoodKey(url) {
  const u = new URL(url);
  u.searchParams.delete("__dg_gen");
  u.searchParams.set("__dg_last", "1");
  return new Request(u.toString(), { method: "GET" });
}

async function store(cache, key, res, rule, pathname, lastKey) {
  if (!(await cacheable(res, pathname))) return;
  // Il corpo letto da fetch è già decompresso: si salva così, senza Content-Encoding/Length dell'origine.
  // Con quelle intestazioni la copia in cache tornava compressa due volte (risposte illeggibili).
  const copy = new Response(await res.clone().arrayBuffer(), res);
  copy.headers.delete("content-encoding");
  copy.headers.delete("content-length");
  copy.headers.set(STORED_AT, String(Date.now()));
  // Durata nella cache di Cloudflare: fresca + utilizzabile mentre si aggiorna.
  copy.headers.set("cache-control", `public, max-age=${rule.fresh + rule.stale}`);
  await cache.put(key, copy.clone());
  if (lastKey) {
    copy.headers.set("cache-control", `public, max-age=${LAST_GOOD_SECONDS}`);
    await cache.put(lastKey, copy);
  }
}

async function unusable(res) {
  if (res.status >= 500) return true;
  if (res.status !== 200) return false;
  const length = Number(res.headers.get("content-length") || 0);
  if (length && length >= 4096) return false;
  const text = await res.clone().text();
  return text.length < 4096 && isEmptyPayload(text);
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

// Invalidazione: ogni modifica riuscita fatta da Admin (/api/admin/*, metodo diverso da GET) cambia la
// «generazione», che entra nella chiave di cache. Le copie di prima non si usano più in questo data center
// di Cloudflare; negli altri scadono entro il loro periodo di freschezza (15–120 s).
const GENERATION_PATH = "/__dg_edge_generation";

async function generation(cache, origin) {
  const hit = await cache.match(new Request(origin + GENERATION_PATH));
  return hit ? (await hit.text()) || "0" : "0";
}

async function bumpGeneration(cache, origin) {
  const value = String(Date.now());
  await cache.put(new Request(origin + GENERATION_PATH), new Response(value, { headers: { "cache-control": "public, max-age=86400" } }));
  return value;
}

export function isAdminWrite(request) {
  const { pathname } = new URL(request.url);
  return request.method !== "GET" && request.method !== "HEAD" && pathname.startsWith("/api/admin/");
}

export async function onRequest({ request, env, waitUntil }) {
  const origin = String(env.BACKEND_ORIGIN || "").replace(/\/+$/, "");
  if (!origin) return new Response("BACKEND_ORIGIN non configurato", { status: 500 });

  const rule = edgeRule(request);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const site = new URL(request.url).origin;
  if (!rule || !cache) {
    const res = await forward(request, env, origin);
    if (cache && isAdminWrite(request) && res.status < 400) {
      try { await bumpGeneration(cache, site); } catch (error) { console.warn("edge cache: invalidazione non riuscita", String(error)); }
    }
    return new Response(res.body, res);
  }

  const { pathname } = new URL(request.url);
  const gen = await generation(cache, site);
  const keyUrl = new URL(request.url);
  keyUrl.searchParams.set("__dg_gen", gen);
  const key = new Request(keyUrl.toString(), { method: "GET" });
  const lastKey = lastGoodKey(request.url);
  const refresh = async () => {
    const res = await forward(request, env, origin);
    const kept = new Response(res.body, res);
    kept.headers.set("x-dg-origin-cache-control", res.headers.get("cache-control") || "no-cache");
    try { await store(cache, key, kept, rule, pathname, lastKey); } catch (error) { console.warn("edge cache: salvataggio non riuscito", pathname, String(error)); }
    return kept;
  };
  // Un solo aggiornamento in background per indirizzo in questa istanza: senza, ogni visita a una copia
  // scaduta lanciava una richiesta in più verso Render.
  const refreshOnce = () => {
    const id = key.url;
    if (!refreshing.has(id)) {
      const job = refresh().catch(() => undefined).finally(() => refreshing.delete(id));
      refreshing.set(id, job);
    }
    return refreshing.get(id);
  };

  const hit = await cache.match(key);
  if (hit) {
    const age = (Date.now() - Number(hit.headers.get(STORED_AT) || 0)) / 1000;
    if (age < rule.fresh) return toClient(hit, "HIT");
    if (age < rule.fresh + rule.stale) {
      const later = refreshOnce();
      if (typeof waitUntil === "function") waitUntil(later);
      return toClient(hit, "STALE");
    }
  }
  // Nessuna copia recente: si chiede al backend. Se esiste un'ultima risposta valida, si aspetta al
  // massimo 4 s (un riavvio di Render ne richiede di più) e la si usa anche se il backend risponde
  // con un errore o con dati vuoti; intanto la richiesta al backend continua e aggiorna la cache.
  const last = await cache.match(lastKey);
  const pending = refresh();
  let fresh = null;
  if (last) {
    fresh = await Promise.race([pending.catch(() => null), new Promise((r) => setTimeout(() => r(null), ORIGIN_TIMEOUT_MS))]);
    if (!fresh) {
      if (typeof waitUntil === "function") waitUntil(pending.catch(() => undefined));
      return toClient(last, "FALLBACK");
    }
    if (await unusable(fresh)) return toClient(last, "FALLBACK");
  } else {
    fresh = await pending;
  }
  return toClient(fresh, "MISS");
}
