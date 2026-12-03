/*
 * FlixIT - server della versione ottimizzata (build di produzione).
 *
 * Serve la cartella build/ sulla porta 3000 (la stessa del vecchio server di sviluppo):
 *  - file compressi (gzip) e messi in cache dal browser per un anno (/static ha nomi con hash);
 *  - index.html mai in cache, cosi' dopo una nuova build il sito si aggiorna subito;
 *  - tutte le altre rotte (/browse/..., /watch/...) restituiscono index.html (app a pagina singola).
 *
 * Dopo ogni modifica al codice: "yarn build" (circa 30 s). Il server legge sempre i file
 * aggiornati, non serve riavviarlo. Per lavorare con il server di sviluppo: "yarn dev".
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { execSync } = require("child_process");

// SERVE_ROOT serve solo ai test, per servire una cartella temporanea.
const ROOT = path.resolve(process.env.SERVE_ROOT || path.join(__dirname, "..", "build"));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".webmanifest": "application/manifest+json",
};
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".map", ".txt", ".svg", ".webmanifest"]);
// Cache dei file compressi: una voce per file (sostituita quando il file cambia) e un tetto
// sulla memoria totale, con le voci usate meno di recente eliminate per prime. Prima la chiave
// includeva la data di modifica: ogni nuova build aggiungeva copie che non venivano mai tolte.
const GZIP_CACHE_MAX_BYTES = Number(process.env.GZIP_CACHE_MAX_BYTES || 64 * 1024 * 1024);
const gzipCache = new Map(); // file -> { mtimeMs, size, body }
const gzipPending = new Map(); // file:mtime -> Promise<Buffer> (una sola compressione per volta)
let gzipCacheBytes = 0;

function rememberGzip(file, entry) {
  const old = gzipCache.get(file);
  if (old) {
    gzipCacheBytes -= old.body.length;
    gzipCache.delete(file);
  }
  if (entry.body.length > GZIP_CACHE_MAX_BYTES) return;
  gzipCache.set(file, entry);
  gzipCacheBytes += entry.body.length;
  for (const [key, value] of gzipCache) {
    if (gzipCacheBytes <= GZIP_CACHE_MAX_BYTES) break;
    gzipCache.delete(key);
    gzipCacheBytes -= value.body.length;
  }
}

// Compressione asincrona (thread pool di zlib): non blocca le altre richieste.
function gzipFor(found) {
  const hit = gzipCache.get(found.file);
  if (hit && hit.mtimeMs === found.stat.mtimeMs && hit.size === found.stat.size) {
    gzipCache.delete(found.file); // in fondo alla coda: usata di recente
    gzipCache.set(found.file, hit);
    return Promise.resolve(hit.body);
  }
  const key = found.file + ":" + found.stat.mtimeMs;
  if (gzipPending.has(key)) return gzipPending.get(key);
  const job = fs.promises.readFile(found.file)
    .then((data) => new Promise((resolve, reject) => zlib.gzip(data, { level: 9 }, (err, out) => (err ? reject(err) : resolve(out)))))
    .then((body) => {
      rememberGzip(found.file, { mtimeMs: found.stat.mtimeMs, size: found.stat.size, body });
      return body;
    })
    .finally(() => gzipPending.delete(key));
  gzipPending.set(key, job);
  return job;
}

function gzipCacheStats() {
  return { entries: gzipCache.size, bytes: gzipCacheBytes, max: GZIP_CACHE_MAX_BYTES };
}

// Se manca la build (primo avvio), la crea prima di partire.
// Solo in esecuzione diretta: un import di test non deve lanciare una build.
if (require.main === module && !fs.existsSync(path.join(ROOT, "index.html"))) {
  console.log("[serve-build] build/ mancante: eseguo la build...");
  execSync("npx craco build", { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, GENERATE_SOURCEMAP: "false" } });
}

function resolveFile(urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  } catch {
    return null;
  }
  const full = path.normalize(path.join(ROOT, clean));
  // Il confine va verificato con il separatore finale: senza, "/../build-altro/x"
  // diventa un percorso che inizia comunque con ROOT ("build-altro" vs "build") e
  // sfuggirebbe alla cartella servita. Accetta solo ROOT stessa o ciò che vi sta dentro.
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return null;
  try {
    const stat = fs.statSync(full);
    if (stat.isFile()) return { file: full, stat };
    if (stat.isDirectory()) {
      const index = path.join(full, "index.html");
      const indexStat = fs.statSync(index);
      if (indexStat.isFile()) return { file: index, stat: indexStat };
    }
  } catch {}
  return null;
}

function send(req, res, found, status) {
  const ext = path.extname(found.file).toLowerCase();
  const type = TYPES[ext] || "application/octet-stream";
  const isStatic = found.file.startsWith(path.join(ROOT, "static") + path.sep);
  const headers = {
    "Content-Type": type,
    "Cache-Control": isStatic ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
    Vary: "Accept-Encoding",
  };
  const acceptsGzip = /gzip/.test(String(req.headers["accept-encoding"] || ""));
  const gzip = acceptsGzip && COMPRESSIBLE.has(ext) && found.stat.size > 1024;
  // Varianti diverse (compressa o no) devono avere ETag diversi.
  const etag = '"' + found.stat.size.toString(16) + "-" + Math.floor(found.stat.mtimeMs).toString(16) + (gzip ? "-gz" : "") + '"';
  headers.ETag = etag;
  // Service worker di WebTorrent: sta in /webtorrent-lib/ ma deve controllare tutto il sito.
  if (found.file.includes(path.join("webtorrent-lib", "")) && /sw(\.min)?\.js$/.test(found.file)) headers["Service-Worker-Allowed"] = "/";
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  if (gzip) {
    gzipFor(found).then((body) => {
      headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = body.length;
      res.writeHead(status, headers);
      res.end(req.method === "HEAD" ? undefined : body);
    }).catch(() => {
      if (res.headersSent) return res.destroy();
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Errore del server");
    });
    return;
  }
  headers["Content-Length"] = found.stat.size;
  res.writeHead(status, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(found.file).pipe(res);
}

// Facoltativo: con API_PROXY=http://127.0.0.1:8001 le richieste /api/... vanno al backend locale,
// come fa Cloudflare in produzione. Serve per provare il sito completo (anche nei test end-to-end).
const API_PROXY = process.env.API_PROXY ? new URL(process.env.API_PROXY) : null;

function proxyApi(req, res) {
  const upstream = http.request({
    hostname: API_PROXY.hostname, port: API_PROXY.port || 80, method: req.method, path: req.url,
    headers: { ...req.headers, host: API_PROXY.host },
  }, (answer) => {
    res.writeHead(answer.statusCode || 502, answer.headers);
    answer.pipe(res);
  });
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ detail: "Backend non raggiungibile" }));
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  if (API_PROXY && (req.url || "").startsWith("/api/")) {
    proxyApi(req, res);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end();
    return;
  }
  const found = resolveFile(req.url || "/");
  if (found) {
    send(req, res, found, 200);
    return;
  }
  // File statici mancanti: 404 vero (non la pagina dell'app).
  if (path.extname((req.url || "").split("?")[0])) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" });
    res.end("Not found");
    return;
  }
  const index = resolveFile("/index.html");
  if (!index) {
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Build non disponibile");
    return;
  }
  send(req, res, index, 200);
});

// Avvia il server solo quando il file viene eseguito direttamente (node serve-build.js),
// non quando viene importato da un test che verifica resolveFile.
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log("[serve-build] Dove Guardarlo (versione ottimizzata) su http://" + HOST + ":" + PORT);
  });
}

module.exports = { resolveFile, ROOT, server, gzipCacheStats };
