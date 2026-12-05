// Test del proxy /api/* di Cloudflare Pages (functions/api/[[path]].js) e della sua cache.
// Si avvia con: node tests-node/api-proxy.test.mjs  (Node 18+, nessuna dipendenza).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, "../functions/api/[[path]].js"), "utf8");
const { onRequest, edgeRule, isEmptyPayload } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

// Cache di Workers minima: conserva le risposte per URL.
const store = new Map();
globalThis.caches = {
  default: {
    async match(req) { const hit = store.get(req.url); return hit ? hit.clone() : undefined; },
    async put(req, res) { store.set(req.url, res.clone()); },
  },
};

let calls = [];
let reply = (url, init) => new Response(JSON.stringify({ ok: true, n: calls.length }), { headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return reply(url, init); };

const env = { BACKEND_ORIGIN: "https://backend.example" };
const pending = [];
const run = (url, init = {}) => onRequest({ request: new Request("https://doveguardarlo.eu" + url, init), env, waitUntil: (p) => pending.push(p) });

// Solo GET anonime agli indirizzi pubblici elencati.
assert.ok(edgeRule(new Request("https://x/api/public/home-bootstrap-fast")));
assert.equal(edgeRule(new Request("https://x/api/public/home-bootstrap-fast", { headers: { authorization: "Bearer t" } })), null);
assert.equal(edgeRule(new Request("https://x/api/public/home-bootstrap-fast", { headers: { "x-flixit-guest": "g" } })), null);
assert.equal(edgeRule(new Request("https://x/api/public/visit", { method: "POST" })), null);
assert.equal(edgeRule(new Request("https://x/api/user/list/abc")), null);
assert.equal(edgeRule(new Request("https://x/api/public/trailer/movie/1")), null);
assert.equal(edgeRule(new Request("https://x/api/public/search?q=dune&user_id=user_abc")), null, "parametri personali");
assert.equal(edgeRule(new Request("https://x/api/public/home-bootstrap-fast", { headers: { cookie: "s=1" } })), null);
assert.ok(edgeRule(new Request("https://x/api/public/search?q=dune")));

// Prima richiesta: al backend. Seconda: dalla cache, senza chiamare Render.
let res = await run("/api/public/home-bootstrap-fast");
assert.equal(res.headers.get("x-dg-edge"), "MISS");
assert.equal(calls.length, 1);
assert.equal(calls[0].url, "https://backend.example/api/public/home-bootstrap-fast");
res = await run("/api/public/home-bootstrap-fast");
assert.equal(res.headers.get("x-dg-edge"), "HIT");
assert.equal(calls.length, 1);
assert.deepEqual(await res.json(), { ok: true, n: 1 });
assert.equal(res.headers.get("x-dg-stored-at"), null, "l'intestazione interna non arriva al browser");

// Risposta dell'origine compressa (fetch la consegna già decompressa ma con Content-Encoding):
// la copia in cache non deve portare con sé quell'intestazione, o tornerebbe compressa due volte.
{
  const before = reply;
  reply = () => new Response(JSON.stringify({ rows: [{ id: 1 }] }), { headers: { "content-type": "application/json", "content-encoding": "gzip", "content-length": "999" } });
  await run("/api/public/hero");
  const saved = store.get("https://doveguardarlo.eu/api/public/hero?__dg_gen=0");
  assert.equal(saved.headers.get("content-encoding"), null);
  assert.equal(saved.headers.get("content-length"), null);
  assert.deepEqual(await saved.clone().json(), { rows: [{ id: 1 }] });
  assert.equal(store.get("https://doveguardarlo.eu/api/public/hero?__dg_last=1").headers.get("content-encoding"), null);
  reply = before;
  calls = calls.filter((c) => !c.url.endsWith("/api/public/hero"));
}

// Scaduta la freschezza: risposta immediata con la copia precedente, aggiornamento in background.
const key = "https://doveguardarlo.eu/api/public/home-bootstrap-fast?__dg_gen=0";
const old = store.get(key);
const aged = new Response(old.body, old);
aged.headers.set("x-dg-stored-at", String(Date.now() - 60_000));
store.set(key, aged);
res = await run("/api/public/home-bootstrap-fast");
assert.equal(res.headers.get("x-dg-edge"), "STALE");
await Promise.all(pending);
assert.equal(calls.length, 2, "aggiornata in background");
res = await run("/api/public/home-bootstrap-fast");
assert.equal(res.headers.get("x-dg-edge"), "HIT");
assert.deepEqual(await res.json(), { ok: true, n: 2 });

// Con un account la richiesta va sempre al backend.
calls = [];
await run("/api/public/sections", { headers: { authorization: "Bearer t" } });
await run("/api/public/sections", { headers: { authorization: "Bearer t" } });
assert.equal(calls.length, 2);

// Risposte da non conservare: errori, no-store, playlist ancora in calcolo.
calls = [];
reply = () => new Response("errore", { status: 502 });
await run("/api/public/menu");
await run("/api/public/menu");
assert.equal(calls.length, 2);
calls = [];
reply = () => new Response("{}", { headers: { "cache-control": "no-store" } });
await run("/api/public/platforms");
await run("/api/public/platforms");
assert.equal(calls.length, 2);
calls = [];
reply = () => new Response(JSON.stringify({ items: [], links: [], pending: true }));
await run("/api/public/videos/movie/1?wait=8");
await run("/api/public/videos/movie/1?wait=8");
assert.equal(calls.length, 2);

// Risposta che varia con l'utente: mai condivisa.
calls = [];
reply = () => new Response("{}", { headers: { vary: "Authorization" } });
await run("/api/public/sections/data");
await run("/api/public/sections/data");
assert.equal(calls.length, 2);

// Una modifica da Admin invalida subito le copie (nuova generazione nella chiave).
calls = [];
reply = () => new Response(JSON.stringify({ hero: calls.length }));
await run("/api/public/hero");
res = await run("/api/public/hero");
assert.equal(res.headers.get("x-dg-edge"), "HIT");
await run("/api/admin/hero", { method: "PUT", body: "{}", headers: { authorization: "Bearer admin", "content-type": "application/json" } });
res = await run("/api/public/hero");
assert.equal(res.headers.get("x-dg-edge"), "MISS", "dopo la modifica si torna al backend");
// Una modifica rifiutata non invalida nulla.
reply = () => new Response("no", { status: 403 });
await run("/api/admin/hero", { method: "PUT", body: "{}" });
reply = () => new Response("{}");
res = await run("/api/public/hero");
assert.equal(res.headers.get("x-dg-edge"), "HIT");

// Risposte vuote (backend appena avviato o catalogo in calcolo): mai in cache.
assert.equal(isEmptyPayload('{"compact":true,"hero":null,"rows":[],"row_count":0}'), true);
assert.equal(isEmptyPayload("{}"), true);
assert.equal(isEmptyPayload("[]"), true);
assert.equal(isEmptyPayload('{"items":[{"id":1}],"links":[]}'), false);
calls = [];
reply = () => new Response('{"compact":true,"hero":null,"rows":[],"row_count":0}', { headers: { "content-type": "application/json" } });
await run("/api/public/home-bootstrap");
await run("/api/public/home-bootstrap");
assert.equal(calls.length, 2, "home vuota non conservata");
calls = [];
reply = () => new Response("{}", { headers: { "cache-control": "no-cache" } });
await run("/api/public/menu?x=1");
await run("/api/public/menu?x=1");
assert.equal(calls.length, 2, "no-cache non conservata");

// Backend in riavvio: si usa l'ultima risposta valida (vuota, errore o troppo lenta).
calls = [];
reply = () => new Response(JSON.stringify({ rows: [{ id: 1 }], hero: { id: 9 } }), { headers: { "content-type": "application/json" } });
res = await run("/api/public/home-bootstrap-fast?v=fallback");
assert.equal(res.headers.get("x-dg-edge"), "MISS");
for (const k of [...store.keys()]) if (k.includes("v=fallback") && !k.includes("__dg_last")) store.delete(k); // scade la copia recente
reply = () => new Response('{"compact":true,"hero":null,"rows":[],"row_count":0}', { headers: { "cache-control": "no-store" } });
res = await run("/api/public/home-bootstrap-fast?v=fallback");
assert.equal(res.headers.get("x-dg-edge"), "FALLBACK");
assert.deepEqual((await res.json()).rows, [{ id: 1 }]);
reply = () => new Response("errore", { status: 503 });
res = await run("/api/public/home-bootstrap-fast?v=fallback");
assert.equal(res.headers.get("x-dg-edge"), "FALLBACK");
reply = () => new Promise((r) => setTimeout(() => r(new Response(JSON.stringify({ rows: [{ id: 2 }] }))), 4500));
const t0 = Date.now();
res = await run("/api/public/home-bootstrap-fast?v=fallback");
assert.equal(res.headers.get("x-dg-edge"), "FALLBACK");
assert.ok(Date.now() - t0 < 4400, "non aspetta il backend lento");
await Promise.all(pending);
res = await run("/api/public/home-bootstrap-fast?v=fallback");
assert.deepEqual((await res.json()).rows, [{ id: 2 }], "il backend lento ha aggiornato la cache in background");
// Senza copia valida si passa la risposta del backend com'è.
reply = () => new Response("errore", { status: 503 });
res = await run("/api/public/hero?nuovo=1");
assert.equal(res.status, 503);

// Le scritture passano con il corpo.
calls = [];
reply = () => new Response("{}");
await run("/api/public/visit", { method: "POST", body: "{\"path\":\"/\"}", headers: { "content-type": "application/json" } });
assert.equal(calls[0].init.method, "POST");
assert.ok(calls[0].init.body);

// Render in avvio risponde con una pagina HTML: per /api diventa un 503 JSON con Retry-After.
calls = [];
reply = () => new Response("<!DOCTYPE html><title>Render - Application loading</title>", { status: 503, headers: { "content-type": "text/html" } });
res = await run("/api/public/hero?avvio=1");
assert.equal(res.status, 503);
assert.equal(res.headers.get("content-type"), "application/json");
assert.equal(res.headers.get("retry-after"), "20");
assert.equal((await res.json()).code, "backend_starting");
// Anche fuori dalla cache (richieste personali).
res = await run("/api/user/list", { headers: { authorization: "Bearer t" } });
assert.equal(res.status, 503);
assert.equal((await res.json()).code, "backend_starting");
// Un errore JSON del backend passa invariato.
reply = () => new Response(JSON.stringify({ detail: "x" }), { status: 500, headers: { "content-type": "application/json" } });
res = await run("/api/user/list", { headers: { authorization: "Bearer t" } });
assert.equal(res.status, 500);
assert.equal((await res.json()).detail, "x");
// Backend irraggiungibile: 503 JSON invece di un'eccezione della funzione.
reply = () => { throw new TypeError("network"); };
res = await run("/api/user/list", { headers: { authorization: "Bearer t" } });
assert.equal(res.status, 503);

// Copie scadute: un solo aggiornamento in background per indirizzo, anche con molte visite insieme.
{
  calls = [];
  reply = () => new Response(JSON.stringify({ rows: [{ id: 9 }] }), { headers: { "content-type": "application/json" } });
  await run("/api/public/menu?dedup=1");
  const key = [...store.keys()].find((k) => k.startsWith("https://doveguardarlo.eu/api/public/menu?dedup=1&__dg_gen="));
  const saved = store.get(key);
  const old = new Response(await saved.clone().text(), saved);
  old.headers.set("x-dg-stored-at", String(Date.now() - 120000)); // scaduta ma ancora utilizzabile
  store.set(key, old);
  calls = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  reply = async () => { await gate; return new Response(JSON.stringify({ rows: [{ id: 10 }] }), { headers: { "content-type": "application/json" } }); };
  const answers = await Promise.all([1, 2, 3, 4, 5].map(() => run("/api/public/menu?dedup=1")));
  assert.ok(answers.every((r) => r.headers.get("x-dg-edge") === "STALE"));
  release();
  await Promise.all(pending.splice(0));
  assert.equal(calls.length, 1, "un solo aggiornamento verso Render");
}

console.log("proxy /api: tutti i controlli superati");
