/*
 * Test del server locale (scripts/serve-build.js), avviato davvero su una cartella temporanea.
 * Nessuna dipendenza esterna: "node tests-node/serve-build.test.js". Esce con codice 1 al
 * primo controllo fallito, così blocca la CI.
 */
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

// Cartella servita e, accanto, una cartella "sorella" con lo stesso prefisso e un segreto.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "serve-build-"));
const root = path.join(tmp, "build");
fs.mkdirSync(path.join(root, "static", "js"), { recursive: true });
fs.mkdirSync(path.join(tmp, "build-altro"));
fs.writeFileSync(path.join(tmp, "build-altro", "segreto.txt"), "NON-DEVE-USCIRE");
fs.writeFileSync(path.join(root, "index.html"), "<!doctype html><title>app</title>" + "x".repeat(2000));
const appJs = "console.log('app');\n".repeat(20000);
fs.writeFileSync(path.join(root, "static", "js", "app.js"), appJs);
// File poco comprimibili per provare il tetto di memoria della cache.
for (const n of [1, 2, 3]) fs.writeFileSync(path.join(root, `rumore${n}.txt`), crypto.randomBytes(40 * 1024).toString("hex"));

// Backend finto per provare l'inoltro di /api (API_PROXY).
const backend = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.writeHead(201, { "Content-Type": "application/json", "X-Backend": "si" });
    res.end(JSON.stringify({ method: req.method, url: req.url, body, auth: req.headers.authorization || null }));
  });
});

process.env.SERVE_ROOT = root;
process.env.GZIP_CACHE_MAX_BYTES = String(120 * 1024);
let serveBuild;

function get(urlPath, headers = {}, method = "GET", body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: serveBuild.server.address().port, path: urlPath, headers, method }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end(body || undefined);
  });
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log("  ok  " + name);
}

(async () => {
  await new Promise((r) => backend.listen(0, "127.0.0.1", r));
  process.env.API_PROXY = `http://127.0.0.1:${backend.address().port}`;
  serveBuild = require("../scripts/serve-build");
  const { resolveFile, ROOT, server, gzipCacheStats } = serveBuild;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await check("resolveFile: niente fuga verso cartelle sorelle o di sistema", () => {
      assert.strictEqual(ROOT, root);
      assert.strictEqual(resolveFile("/../build-altro/segreto.txt"), null);
      assert.strictEqual(resolveFile("/../../etc/passwd"), null);
      assert.strictEqual(resolveFile("/%2e%2e/build-altro/segreto.txt"), null);
      assert.strictEqual(resolveFile("/%E0%A4%A"), null);
      assert.strictEqual(resolveFile("/static/js/app.js").file, path.join(root, "static", "js", "app.js"));
    });

    await check("HTTP: la richiesta con ../ non legge il segreto", async () => {
      for (const p of ["/../build-altro/segreto.txt", "/%2e%2e/build-altro/segreto.txt", "/..%2fbuild-altro/segreto.txt"]) {
        const r = await get(p);
        assert.ok(!r.body.toString().includes("NON-DEVE-USCIRE"), "segreto esposto da " + p);
      }
    });

    await check("gzip: contenuto identico, ETag distinti per le due varianti, 304", async () => {
      const gz = await get("/static/js/app.js", { "Accept-Encoding": "gzip" });
      assert.strictEqual(gz.status, 200);
      assert.strictEqual(gz.headers["content-encoding"], "gzip");
      assert.strictEqual(zlib.gunzipSync(gz.body).toString(), appJs);
      const plain = await get("/static/js/app.js");
      assert.strictEqual(plain.headers["content-encoding"], undefined);
      assert.strictEqual(plain.body.toString(), appJs);
      assert.notStrictEqual(gz.headers.etag, plain.headers.etag);
      const again = await get("/static/js/app.js", { "Accept-Encoding": "gzip", "If-None-Match": gz.headers.etag });
      assert.strictEqual(again.status, 304);
    });

    await check("richieste simultanee sullo stesso file: tutte corrette", async () => {
      fs.writeFileSync(path.join(root, "static", "js", "parallelo.js"), appJs + "//p");
      const all = await Promise.all(Array.from({ length: 12 }, () => get("/static/js/parallelo.js", { "Accept-Encoding": "gzip" })));
      for (const r of all) assert.strictEqual(zlib.gunzipSync(r.body).toString(), appJs + "//p");
    });

    await check("file aggiornato: si serve la nuova versione e la cache non si duplica", async () => {
      const before = gzipCacheStats().entries;
      const file = path.join(root, "static", "js", "app.js");
      fs.writeFileSync(file, appJs + "// v2");
      fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
      const r = await get("/static/js/app.js", { "Accept-Encoding": "gzip" });
      assert.ok(zlib.gunzipSync(r.body).toString().endsWith("// v2"));
      assert.strictEqual(gzipCacheStats().entries, before);
    });

    await check("la cache rispetta il tetto di memoria", async () => {
      for (const n of [1, 2, 3]) await get(`/rumore${n}.txt`, { "Accept-Encoding": "gzip" });
      const stats = gzipCacheStats();
      assert.ok(stats.bytes <= stats.max, `cache ${stats.bytes} byte oltre il tetto ${stats.max}`);
    });

    await check("rotta dell'app senza estensione: risponde index.html", async () => {
      const r = await get("/browse/movie/1");
      assert.strictEqual(r.status, 200);
      assert.ok(r.body.toString().includes("<title>app</title>"));
      assert.strictEqual((await get("/static/js/manca.js")).status, 404);
    });
    await check("API_PROXY: /api/ arriva al backend con metodo, corpo e token", async () => {
      const r = await get("/api/auth/login?x=1", { "Content-Type": "application/json", Authorization: "Bearer t" }, "POST", '{"a":1}');
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.headers["x-backend"], "si");
      const echo = JSON.parse(r.body.toString());
      assert.deepStrictEqual(echo, { method: "POST", url: "/api/auth/login?x=1", body: '{"a":1}', auth: "Bearer t" });
    });
  } finally {
    server.close();
    backend.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log("serve-build: " + passed + " controlli superati");
})().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});
