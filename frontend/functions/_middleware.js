// Cloudflare Pages: titolo, descrizione e anteprima (Google, WhatsApp, Telegram...) per ogni pagina.
// Il sito è una app React: senza questa funzione tutte le pagine avrebbero lo stesso titolo e la
// stessa descrizione. Qui l'HTML viene riscritto al volo con i dati del titolo o della pagina.
// Variabili in Cloudflare Pages: BACKEND_ORIGIN (già usata per /api) e, facoltativa,
// GOOGLE_SITE_VERIFICATION (il codice del meta tag di Google Search Console).
const SITE = "https://doveguardarlo.eu";
const DEFAULT_IMAGE = SITE + "/icon-512.png";
const PRIVATE = /^\/(admin|account|watch|accedi|registrati|invito|benvenuto)(\/|$)/;
const STATIC_PAGES = {
  "/": { title: "doveguardarlo – dove guardare film e serie TV in Italia", description: "Scopri su quale piattaforma guardare film e serie TV in Italia: Netflix, Prime Video, Disney+, NOW e le altre, con prezzi di noleggio e acquisto, novità e uscite in arrivo." },
  "/archivio": { title: "Catalogo film e serie TV in streaming in Italia | doveguardarlo", description: "Tutti i film e le serie disponibili in Italia, con filtri per piattaforma, qualità 4K, anno, genere, durata e lingua." },
  "/piattaforme": { title: "Piattaforme di streaming in Italia: novità e catalogo | doveguardarlo", description: "Netflix, Prime Video, Disney+, Apple TV, HBO Max, NOW e le altre: le novità di ogni piattaforma di streaming in Italia." },
  "/film": { title: "Film in streaming in Italia: dove guardarli | doveguardarlo", description: "I film disponibili in streaming in Italia e su quale piattaforma guardarli." },
  "/serie-tv": { title: "Serie TV in streaming in Italia: dove guardarle | doveguardarlo", description: "Le serie TV disponibili in streaming in Italia e su quale piattaforma guardarle." },
  "/premium": { title: "Premium: piani, vantaggi e prezzi | doveguardarlo", description: "Scopri doveguardarlo Premium: sezioni esclusive Prime Visioni e Cinema d'Autore, qualità fino a 1080p, piani Base, Pro e Unlimited senza rinnovo automatico." },
  "/privacy": { title: "Privacy e cookie | doveguardarlo", description: "Quali dati raccoglie doveguardarlo, perché e per quanto tempo: niente cookie di profilazione, solo conteggi anonimi delle visite." },
  "/termini": { title: "Termini di utilizzo | doveguardarlo", description: "Le regole semplici per usare doveguardarlo: account personale, Premium a pagamento una tantum senza rinnovo automatico e uso corretto del servizio." },
  "/richiedi-un-titolo": { title: "Richiedi un titolo: film e serie TV da aggiungere | doveguardarlo", description: "Non trovi un film o una serie TV nel catalogo? Richiedilo e segui lo stato della tua richiesta finché non viene aggiunto." },
};

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MISSING = Object.freeze({ missing: true });

async function fromBackend(env, path) {
  const origin = String(env.BACKEND_ORIGIN || "").replace(/\/+$/, "");
  if (!origin) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(origin + path, { signal: controller.signal, cf: { cacheTtl: 3600, cacheEverything: true } });
    clearTimeout(timer);
    // 404 esplicito del backend = il contenuto non esiste. Qualsiasi altro errore (timeout,
    // 5xx) resta "sconosciuto": la pagina non va marcata 404 per un problema temporaneo.
    if (res.status === 404) return MISSING;
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Le rotte che l'app React riconosce (specchio di src/routes/index.tsx). Servono a distinguere
// un indirizzo reale senza meta dedicati (es. /my-list) da uno inventato, che deve rispondere
// 404 e non essere indicizzato. Un test (frontend/tests-node/middleware.test.mjs) confronta
// questa lista con il file delle rotte: se si aggiunge una pagina all'app va aggiunta anche qui.
const SEG = "[^/]+";
const KNOWN_ROUTES = [
  "", "browse", "browse/genre/(movie|tv)", "browse/(latest|trending)", `browse/${SEG}/${SEG}`,
  "my-list", "film", "serie-tv", "serie", "cinema", "archivio", "archivio-locale",
  "piattaforme", `piattaforma/${SEG}`, `p/${SEG}`, "premium", "premium/(success|paypal-return|cancel)",
  "richiedi-un-titolo", "privacy", "termini", "termini-e-condizioni", `genre/${SEG}`, "watch", `watch/${SEG}/${SEG}`, "account",
  "accedi", "registrati", "benvenuto", `invito/${SEG}`, "admin", `admin/${SEG}(/.*)?`,
].map((p) => new RegExp(`^/${p}$`));

function isKnownRoute(path) {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return KNOWN_ROUTES.some((re) => re.test(clean));
}

async function metaFor(env, path) {
  const title = path.match(/^\/browse\/(movie|tv)\/(\d+)/);
  if (title) return await fromBackend(env, `/api/public/seo/${title[1]}/${title[2]}`);
  const platform = path.match(/^\/piattaforma\/([a-z0-9-]+)/);
  if (platform) return await fromBackend(env, `/api/public/seo-platform/${platform[1]}`);
  const page = STATIC_PAGES[path.replace(/\/+$/, "") || "/"];
  return page ? { ...page, url: SITE + (path === "/" ? "/" : path.replace(/\/+$/, "")), type: "website" } : null;
}

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method !== "GET" || path.startsWith("/api/")) return next();

  if (path === "/sitemap.xml") {
    const origin = String(env.BACKEND_ORIGIN || "").replace(/\/+$/, "");
    const res = await fetch(origin + "/api/public/sitemap.xml", { cf: { cacheTtl: 21600, cacheEverything: true } });
    return new Response(res.body, { status: res.status, headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=21600" } });
  }
  // File con hash di /static/: se manca (per esempio mentre una nuova versione si sta pubblicando)
  // Cloudflare risponderebbe con la pagina dell'app e la regola «immutable» di _headers la farebbe
  // tenere per un anno nella cache del browser al posto dello script o del CSS: home rotta per sempre.
  // Un file mancante risponde 404 e non si mette in cache.
  if (path.startsWith("/static/")) {
    const asset = await next();
    if ((asset.headers.get("content-type") || "").includes("text/html")) {
      return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }
    return asset;
  }
  if (/\.[a-z0-9]{2,5}$/i.test(path)) return next();

  const response = await next();
  if (!(response.headers.get("content-type") || "").includes("text/html")) return response;

  const isPrivate = PRIVATE.test(path);
  const found = isPrivate ? null : await metaFor(env, path);
  const missing = found === MISSING;
  const meta = missing ? null : found;

  // Soft 404: un indirizzo inventato, o una pagina di dettaglio/piattaforma il cui
  // contenuto non esiste, deve rispondere 404 e non essere indicizzato. Le rotte reali
  // dell'app (anche senza meta dedicati) restano 200.
  const isContentRoute = /^\/browse\/(movie|tv)\/\d+/.test(path) || /^\/piattaforma\/[a-z0-9-]+/.test(path);
  const notFound = !isPrivate && ((isContentRoute && missing) || (!isContentRoute && !isKnownRoute(path)));

  const canonical = meta?.url || SITE + path;
  const extra = [];
  if (isPrivate || notFound) extra.push('<meta name="robots" content="noindex, nofollow" />');
  if (env.GOOGLE_SITE_VERIFICATION) extra.push(`<meta name="google-site-verification" content="${esc(env.GOOGLE_SITE_VERIFICATION)}" />`);
  if (meta) {
    extra.push(
      `<link rel="canonical" href="${esc(canonical)}" />`,
      `<meta property="og:type" content="${esc(meta.type || "website")}" />`,
      `<meta property="og:url" content="${esc(canonical)}" />`,
      `<meta property="og:description" content="${esc(meta.description)}" />`,
      `<meta property="og:image" content="${esc(meta.image || DEFAULT_IMAGE)}" />`,
      `<meta property="og:locale" content="it_IT" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${esc(meta.title)}" />`,
      `<meta name="twitter:description" content="${esc(meta.description)}" />`,
      `<meta name="twitter:image" content="${esc(meta.image || DEFAULT_IMAGE)}" />`,
    );
    if (meta.schema) extra.push(`<script type="application/ld+json">${JSON.stringify(meta.schema).replace(/</g, "\\u003c")}</script>`);
  }

  let rewriter = new HTMLRewriter();
  if (meta) {
    rewriter = rewriter
      .on("title", { element(el) { el.setInnerContent(meta.title); } })
      .on('meta[name="description"]', { element(el) { el.setAttribute("content", meta.description); } })
      .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", meta.title); } });
  }
  if (extra.length) rewriter = rewriter.on("head", { element(el) { el.append(extra.join(""), { html: true }); } });
  const out = rewriter.transform(response);
  const headers = new Headers(out.headers);
  headers.set("Cache-Control", "no-cache");
  // La pagina 404 dell'app viene servita da Cloudflare con stato 200: qui lo correggiamo
  // a 404 così Google non la indicizza come pagina valida (soft 404).
  const status = notFound && out.status === 200 ? 404 : out.status;
  return new Response(out.body, { status, headers });
}
