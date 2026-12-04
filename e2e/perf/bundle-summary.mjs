// Confronta due build del sito (prima e dopo): peso del JavaScript iniziale, di tutti i pezzi e dei
// moduli più grandi del file principale (da source-map-explorer).
// Uso: node bundle-summary.mjs <build prima> <build dopo>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import path from "node:path";

function analyse(build) {
  const manifest = JSON.parse(readFileSync(path.join(build, "asset-manifest.json"), "utf8"));
  const jsDir = path.join(build, "static", "js");
  const size = (file) => {
    const buf = readFileSync(file);
    return { kb: Math.round(buf.length / 1024), gzKb: Math.round(gzipSync(buf, { level: 9 }).length / 1024) };
  };
  const chunks = readdirSync(jsDir).filter((f) => f.endsWith(".js")).map((f) => ({ file: f, ...size(path.join(jsDir, f)) }))
    .sort((a, b) => b.gzKb - a.gzKb);
  const entry = (manifest.entrypoints || []).filter((f) => f.endsWith(".js")).map((f) => ({ file: path.basename(f), ...size(path.join(build, f)) }));
  const css = (manifest.entrypoints || []).filter((f) => f.endsWith(".css")).map((f) => ({ file: path.basename(f), ...size(path.join(build, f)) }));
  const main = entry.find((e) => e.file.startsWith("main.")) || entry[0];
  let modules = [];
  try {
    const raw = execFileSync("source-map-explorer", [path.join(jsDir, main.file), "--json", "--no-border-checks"], { maxBuffer: 64 * 1024 * 1024 }).toString();
    const files = JSON.parse(raw).results?.[0]?.files || {};
    const groups = {};
    for (const [name, info] of Object.entries(files)) {
      const m = name.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      const key = m ? m[1] : name.startsWith("src/") || name.includes("/src/") ? "src/" + (name.split("/src/").pop() || name).split("/").slice(0, 2).join("/") : name;
      groups[key] = (groups[key] || 0) + (info.size || 0);
    }
    modules = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, bytes]) => ({ name, kb: Math.round(bytes / 1024) }));
  } catch (e) {
    modules = [{ name: "errore source-map-explorer", kb: 0, detail: String(e).slice(0, 200) }];
  }
  const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
  return {
    initialJs: { files: entry, kb: sum(entry, "kb"), gzKb: sum(entry, "gzKb") },
    initialCss: { files: css, kb: sum(css, "kb"), gzKb: sum(css, "gzKb") },
    allJs: { count: chunks.length, kb: sum(chunks, "kb"), gzKb: sum(chunks, "gzKb") },
    biggestChunks: chunks.slice(0, 12),
    mainModules: modules,
    hlsInMain: modules.some((m) => m.name === "hls.js"),
  };
}

const [before, after] = process.argv.slice(2);
const out = { prima: analyse(before), dopo: analyse(after) };
const pct = (a, b) => (a ? Math.round(((b - a) / a) * 1000) / 10 : null);
out.variazione = {
  jsInizialeGzPct: pct(out.prima.initialJs.gzKb, out.dopo.initialJs.gzKb),
  jsInizialeKbPct: pct(out.prima.initialJs.kb, out.dopo.initialJs.kb),
  cssInizialeGzPct: pct(out.prima.initialCss.gzKb, out.dopo.initialCss.gzKb),
};
console.log(JSON.stringify(out, null, 1));
statSync(before);
