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

const ROOT = path.join(__dirname, "..", "build");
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
const gzipCache = new Map();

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
  const etag = '"' + found.stat.size.toString(16) + "-" + Math.floor(found.stat.mtimeMs).toString(16) + '"';
  headers.ETag = etag;
  // Service worker di WebTorrent: sta in /webtorrent-lib/ ma deve controllare tutto il sito.
  if (found.file.includes(path.join("webtorrent-lib", "")) && /sw(\.min)?\.js$/.test(found.file)) headers["Service-Worker-Allowed"] = "/";
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const acceptsGzip = /gzip/.test(String(req.headers["accept-encoding"] || ""));
  if (acceptsGzip && COMPRESSIBLE.has(ext) && found.stat.size > 1024) {
    const key = found.file + ":" + found.stat.mtimeMs;
    let body = gzipCache.get(key);
    if (!body) {
      body = zlib.gzipSync(fs.readFileSync(found.file), { level: 9 });
      gzipCache.set(key, body);
    }
    headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = body.length;
    res.writeHead(status, headers);
    res.end(req.method === "HEAD" ? undefined : body);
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

const server = http.createServer((req, res) => {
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

module.exports = { resolveFile, ROOT };
