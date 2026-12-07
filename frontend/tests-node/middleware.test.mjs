// Test del middleware di Cloudflare Pages (functions/_middleware.js).
// Si avvia con: node tests-node/middleware.test.mjs  (Node 18+, nessuna dipendenza).
// Importa il file reale e lo esegue con un HTMLRewriter minimo e un backend simulato.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, "../functions/_middleware.js"), "utf8");
const { onRequest } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

// HTMLRewriter di Workers non esiste in Node: questo raccoglie gli elementi aggiunti
// all'<head> e li inserisce nel testo, quanto basta per verificare cosa esce.
globalThis.HTMLRewriter = class {
  constructor() { this.head = []; this.title = null; }
  on(selector, handler) {
    if (selector === "head") handler.element({ append: (html) => this.head.push(html) });
    if (selector === "title") handler.element({ setInnerContent: (t) => { this.title = t; } });
    if (selector.startsWith("meta")) handler.element({ setAttribute() {} });
    return this;
  }
  transform(response) {
    const rewriter = this;
    const body = response.__html.replace("</head>", rewriter.head.join("") + "</head>")
      .replace(/<title>.*?<\/title>/, rewriter.title ? `<title>${rewriter.title}</title>` : "$&");
    return new Response(body, { status: response.status, headers: response.headers });
  }
};

const SHELL = "<html><head><title>doveguardarlo</title></head><body><div id=root></div></body></html>";
function htmlNext() {
  const res = new Response(SHELL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  res.__html = SHELL;
  return res;
}

// Backend simulato: titolo 438631 esiste, 999999999 no (404), 777 va in errore 500.
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.endsWith("/api/public/seo/movie/438631")) {
    return new Response(JSON.stringify({ title: "Dove guardare Dune (2021)", description: "d", url: "https://doveguardarlo.eu/browse/movie/438631", type: "video.movie" }), { status: 200 });
  }
  if (u.endsWith("/api/public/seo-platform/netflix")) {
    return new Response(JSON.stringify({ title: "Netflix", description: "d", url: "https://doveguardarlo.eu/piattaforma/netflix" }), { status: 200 });
  }
  if (u.includes("/api/public/seo/movie/777")) return new Response("boom", { status: 500 });
  return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
};

async function visit(p) {
  const res = await onRequest({
    request: new Request("https://doveguardarlo.eu" + p),
    next: async () => htmlNext(),
    env: { BACKEND_ORIGIN: "https://backend.test" },
  });
  return { status: res.status, html: await res.text() };
}

let passed = 0;
async function check(name, fn) { await fn(); passed += 1; console.log("  ok  " + name); }

await check("indirizzo inventato: 404 e noindex", async () => {
  const r = await visit("/questa-pagina-non-esiste");
  assert.equal(r.status, 404);
  assert.match(r.html, /noindex/);
});

await check("titolo inesistente (404 dal backend): 404 e noindex", async () => {
  const r = await visit("/browse/movie/999999999");
  assert.equal(r.status, 404);
  assert.match(r.html, /noindex/);
});

await check("backend in errore: la pagina vera NON diventa 404", async () => {
  const r = await visit("/browse/movie/777");
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.html, /noindex/);
});

await check("dettaglio valido: 200, canonical e titolo SEO", async () => {
  const r = await visit("/browse/movie/438631");
  assert.equal(r.status, 200);
  assert.match(r.html, /rel="canonical" href="https:\/\/doveguardarlo.eu\/browse\/movie\/438631"/);
  assert.match(r.html, /<title>Dove guardare Dune \(2021\)<\/title>/);
  assert.doesNotMatch(r.html, /noindex/);
});

await check("piattaforma valida: 200; piattaforma inesistente: 404", async () => {
  assert.equal((await visit("/piattaforma/netflix")).status, 200);
  assert.equal((await visit("/piattaforma/inventata")).status, 404);
});

await check("pagine private: noindex ma stato invariato", async () => {
  const r = await visit("/account");
  assert.equal(r.status, 200);
  assert.match(r.html, /noindex/);
});

// Ogni rotta dichiarata nell'app deve essere riconosciuta dal middleware (niente falsi 404).
await check("tutte le rotte di src/routes/index.tsx rispondono 200", async () => {
  const routes = readFileSync(path.join(here, "../src/routes/index.tsx"), "utf8");
  const constants = readFileSync(path.join(here, "../src/constant/index.ts"), "utf8");
  const MAIN = {};
  for (const m of constants.matchAll(/(\w+):\s*"([^"]+)"/g)) MAIN[m[1]] = m[2];
  const found = new Set();
  // Le pagine admin sono figlie di "/admin/:adminSession": tutto ciò che viene dopo quella
  // riga (fino alla rotta "*") è un sotto-percorso di quel genitore.
  const adminAt = routes.indexOf('"/admin/:adminSession"');
  for (const m of routes.matchAll(/path:\s*(`[^`]+`|"[^"]+"|MAIN_PATH\.\w+)/g)) {
    let p = m[1];
    if (m.index > adminAt + 30 && p !== '"*"') {
      found.add("/admin/:adminSession/" + p.slice(1, -1));
      continue;
    }
    if (p.startsWith("MAIN_PATH.")) p = MAIN[p.slice(10)];
    else p = p.slice(1, -1).replace(/\$\{MAIN_PATH\.(\w+)\}/g, (_, k) => MAIN[k]);
    // ":genreId" è un figlio annidato: il suo percorso completo viene aggiunto più sotto.
    if (!p || p === "*" || p.includes("..") || p.startsWith(":")) continue;
    found.add(p);
  }
  // Rotte annidate: genre/:genreId e le pagine admin stanno sotto un genitore.
  // "/genre" da solo non ha una pagina (solo il figlio :genreId), quindi nell'app è un 404.
  found.delete(MAIN.genreExplore);
  found.add("genre/:genreId");
  for (const sub of ["hero", "users", "telegram"]) found.add(`/admin/:adminSession/${sub}`);
  // Sezioni segnaposto generate da PLACEHOLDER_SECTIONS.
  const placeholder = readFileSync(path.join(here, "../src/pages/ComingSoonPage.tsx"), "utf8");
  for (const m of placeholder.matchAll(/"(\/[a-z0-9-]+)"\s*:/g)) found.add(m[1]);

  assert.ok(found.size > 20, "estratte troppo poche rotte: " + found.size);
  const samples = { ":slug": "netflix", ":mediaType": "movie", ":id": "438631", ":genreId": "28", ":adminSession": "abc" };
  for (const route of found) {
    const concrete = ("/" + route.replace(/^\//, "")).replace(/:\w+/g, (k) => samples[k] || "x");
    if (concrete === "/" || concrete.startsWith("/browse/movie/") || concrete.startsWith("/piattaforma/")) continue;
    const r = await visit(concrete);
    assert.notEqual(r.status, 404, `la rotta ${route} (${concrete}) risulterebbe 404`);
  }
});

// Uno script o un CSS di /static/ che non esiste: 404 senza cache, mai la pagina dell'app
// (con la regola «immutable» il browser la terrebbe un anno al posto del file).
{
  const missing = await visit("/static/js/540.nonesiste.chunk.js");
  assert.equal(missing.status, 404);
  assert.ok(!missing.html.includes("<html"));
  const real = await onRequest({
    request: new Request("https://doveguardarlo.eu/static/css/main.css"),
    next: async () => new Response("body{}", { status: 200, headers: { "content-type": "text/css" } }),
    env: { BACKEND_ORIGIN: "https://backend.test" },
  });
  assert.equal(real.status, 200);
  assert.equal(await real.text(), "body{}");
  passed += 1;
  console.log("  ok  file mancanti di /static/: 404 non memorizzabile");
}

await check("homepage: dati strutturati WebSite e Organization", async () => {
  const r = await visit("/");
  assert.equal(r.status, 200);
  assert.match(r.html, /schema\.org/);
  assert.match(r.html, /"WebSite"/);
  assert.match(r.html, /"Organization"/);
  assert.match(r.html, /"doveguardarlo"/);
});

await check("dettaglio valido: BreadcrumbList e og:site_name", async () => {
  const r = await visit("/browse/movie/438631");
  assert.match(r.html, /BreadcrumbList/);
  assert.match(r.html, /og:site_name/);
});

await check("verifica Bing: meta tag se variabile presente", async () => {
  const res = await onRequest({
    request: new Request("https://doveguardarlo.eu/"),
    next: async () => htmlNext(),
    env: { BACKEND_ORIGIN: "https://backend.test", BING_SITE_VERIFICATION: "BINGCODE123" },
  });
  const html = await res.text();
  assert.match(html, /msvalidate\.01.*BINGCODE123/);
});

console.log("_middleware: " + passed + " controlli superati");
