// Riassume i report Lighthouse di una cartella (*.json): mediana di 3 corse per pagina e dispositivo.
// Uso: node lh-summary.mjs <cartella> [file di uscita]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] || "audit-out/lh";
const groups = {};
for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
  const [page, device] = f.replace(/-\d+\.json$/, "").split("__");
  let r;
  try { r = JSON.parse(readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
  if (r.runtimeError?.code) { (groups[`${page}__${device}`] ||= []).push({ error: r.runtimeError.code }); continue; }
  const a = r.audits;
  (groups[`${page}__${device}`] ||= []).push({
    perf: Math.round((r.categories.performance?.score || 0) * 100),
    a11y: Math.round((r.categories.accessibility?.score || 0) * 100),
    bp: Math.round((r.categories["best-practices"]?.score || 0) * 100),
    seo: Math.round((r.categories.seo?.score || 0) * 100),
    fcp: a["first-contentful-paint"]?.numericValue, lcp: a["largest-contentful-paint"]?.numericValue,
    tbt: a["total-blocking-time"]?.numericValue, cls: a["cumulative-layout-shift"]?.numericValue,
    si: a["speed-index"]?.numericValue, bytes: a["total-byte-weight"]?.numericValue,
    bench: r.environment?.benchmarkIndex,
    requests: a["network-requests"]?.details?.items?.length,
    opportunities: Object.values(a).filter((x) => x.details?.type === "opportunity" && (x.details.overallSavingsMs || 0) > 100)
      .map((x) => ({ id: x.id, ms: Math.round(x.details.overallSavingsMs), kb: Math.round((x.details.overallSavingsBytes || 0) / 1024) })),
    failing: Object.values(a).filter((x) => x.score !== null && x.score < 0.5 && ["binary", "numeric"].includes(x.scoreDisplayMode)).map((x) => x.id).slice(0, 25),
  });
}
const median = (xs) => { const s = xs.filter((x) => typeof x === "number").sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const out = {};
for (const [k, runs] of Object.entries(groups)) {
  const ok = runs.filter((r) => !r.error);
  const m = (key) => median(ok.map((r) => r[key]));
  out[k] = {
    runs: runs.length, errors: runs.filter((r) => r.error).map((r) => r.error),
    perf: m("perf"), a11y: m("a11y"), bestPractices: m("bp"), seo: m("seo"),
    fcpMs: Math.round(m("fcp") || 0), lcpMs: Math.round(m("lcp") || 0), tbtMs: Math.round(m("tbt") || 0),
    cls: Number((m("cls") || 0).toFixed(3)), speedIndexMs: Math.round(m("si") || 0),
    kb: Math.round((m("bytes") || 0) / 1024), requests: m("requests"),
    // Velocità della macchina misurata da Lighthouse (più alto = più veloce): spiega le differenze tra giri.
    benchmarkIndex: Math.round(m("bench") || 0), perfRuns: ok.map((r) => r.perf),
    lcpRange: ok.length ? [Math.round(Math.min(...ok.map((r) => r.lcp))), Math.round(Math.max(...ok.map((r) => r.lcp)))] : null,
    opportunities: ok[0]?.opportunities || [], failing: ok[0]?.failing || [],
  };
}
writeFileSync(process.argv[3] || path.join(dir, "..", "lighthouse.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
