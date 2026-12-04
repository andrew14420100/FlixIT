import { test, chromium, devices, type BrowserContext, type Page, type CDPSession } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Confronto prima/dopo nelle stesse condizioni: produzione e anteprima si misurano a turno, nello stesso
 * browser e sulla stessa macchina, per 3 giri. Per ogni giro e dispositivo:
 * - caricamento (LCP, CLS, lavoro bloccante), dati scaricati in 30 s divisi per tipo (video compreso);
 * - interazioni reali (ricerca, frecce dei caroselli, apertura di una scheda, menu, play): INP misurato
 *   con l'API Event Timing come fa la libreria web-vitals (durata massima per interazione);
 * - fluidità dello scorrimento (fotogrammi al secondo e fotogrammi oltre 33 ms);
 * - memoria e nodi dopo 8 navigazioni tra home e scheda (uso prolungato);
 * - errori JavaScript non gestiti.
 * Android: Chrome con emulazione Pixel 7 e CPU rallentata 4 volte via DevTools (simulazione di un telefono
 * di fascia media). Nessuna misura viene da un dispositivo reale.
 */
const OUT = path.join(__dirname, "..", process.env.PERF_OUT || "perf-out");
mkdirSync(OUT, { recursive: true });
const TARGETS = String(process.env.TARGETS || "produzione=https://doveguardarlo.eu")
  .split(",").map((p) => p.split("=")).map(([label, url]) => ({ label, url: url.replace(/\/+$/, "") }));
const ROUNDS = Number(process.env.ROUNDS || 3);
const DETAIL = "/browse/movie/438631"; // Dune: trailer diretto Apple

const PROFILES = {
  desktop: { options: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, cpu: 1 },
  android: { options: { ...devices["Pixel 7"] }, cpu: 4 },
} as const;

const INIT = (releaseSeen: string) => {
  const w = window as any;
  w.__perf = { events: [] as any[], lcp: 0, cls: 0, long: [] as number[] };
  try { localStorage.setItem("dg:welcome-seen-v3", "1"); if (releaseSeen) localStorage.setItem("flixit:release-seen", releaseSeen); } catch { /* */ }
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e: any) => {
      if (e.interactionId) w.__perf.events.push({ id: e.interactionId, name: e.name, d: e.duration, t: e.startTime, target: (e.target?.getAttribute?.("data-testid") || e.target?.getAttribute?.("aria-label") || e.target?.tagName || "").slice(0, 40) });
    })).observe({ type: "event", buffered: true, durationThreshold: 16 } as any);
  } catch { /* */ }
  try { new PerformanceObserver((l) => { const e = l.getEntries(); w.__perf.lcp = e[e.length - 1].startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => l.getEntries().forEach((e: any) => { if (!e.hadRecentInput) w.__perf.cls += e.value; })).observe({ type: "layout-shift", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__perf.long.push(e.duration))).observe({ type: "longtask", buffered: true }); } catch { /* */ }
};

type Bytes = Record<string, number>;

async function network(cdp: CDPSession) {
  const kinds = new Map<string, string>();
  const bytes: Bytes = {};
  const edge: Record<string, number> = {};
  await cdp.send("Network.enable");
  cdp.on("Network.responseReceived", (e: any) => {
    const url = String(e.response.url || "");
    const mime = String(e.response.mimeType || "");
    const kind = /mpegurl|mp2t|mp4|video|\.m3u8|\.ts(\?|$)|itunes-assets|\.m4s/i.test(mime + " " + url) ? "video"
      : e.type === "Image" ? "immagini" : e.type === "Script" ? "js" : e.type === "Stylesheet" ? "css" : e.type === "Font" ? "font"
      : url.includes("/api/") ? "api" : e.type === "Document" ? "html" : "altro";
    kinds.set(e.requestId, kind);
    const h = e.response.headers || {};
    const state = h["x-dg-edge"] || h["X-Dg-Edge"];
    if (state) edge[state] = (edge[state] || 0) + 1;
  });
  cdp.on("Network.loadingFinished", (e: any) => {
    const k = kinds.get(e.requestId) || "altro";
    bytes[k] = (bytes[k] || 0) + Number(e.encodedDataLength || 0);
  });
  return {
    take() {
      const out: Bytes = {};
      for (const [k, v] of Object.entries(bytes)) { out[k] = Math.round(v / 1024); bytes[k] = 0; }
      out.totale = Object.values(out).reduce((s, v) => s + v, 0);
      const e = { ...edge }; for (const k of Object.keys(edge)) delete edge[k];
      return { kb: out, edge: e };
    },
  };
}

async function loadMetrics(page: Page) {
  return page.evaluate(() => {
    const p = (window as any).__perf || {};
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const fcp = (performance.getEntriesByName("first-contentful-paint")[0] as any)?.startTime || 0;
    return {
      ttfb: Math.round(nav?.responseStart || 0), fcp: Math.round(fcp), lcp: Math.round(p.lcp || 0), cls: Number((p.cls || 0).toFixed(4)),
      tbt: Math.round((p.long || []).reduce((s: number, d: number) => s + Math.max(0, d - 50), 0)), longTasks: (p.long || []).length,
      load: Math.round(nav?.loadEventEnd || 0),
    };
  });
}

async function interactions(page: Page) {
  return page.evaluate(() => {
    const byId = new Map<number, any>();
    for (const e of (window as any).__perf?.events || []) {
      const prev = byId.get(e.id);
      if (!prev || e.d > prev.d) byId.set(e.id, e);
    }
    const list = Array.from(byId.values()).sort((a, b) => b.d - a.d);
    // web-vitals: con meno di 50 interazioni l'INP è la più lenta.
    return { count: list.length, inp: list.length ? Math.round(list[0].d) : null, worst: list.slice(0, 4).map((e) => ({ ms: Math.round(e.d), event: e.name, target: e.target })) };
  });
}

async function fps(page: Page, steps = 14, mobile = false) {
  await page.evaluate(() => {
    const w = window as any;
    w.__frames = [];
    let last = performance.now();
    const tick = (t: number) => { w.__frames.push(t - last); last = t; if (w.__frames.length < 2000) w.__raf = requestAnimationFrame(tick); };
    w.__raf = requestAnimationFrame(tick);
  });
  for (let i = 0; i < steps; i++) {
    if (mobile) await page.evaluate(() => window.scrollBy({ top: 420, behavior: "instant" as ScrollBehavior }));
    else await page.mouse.wheel(0, 420);
    await page.waitForTimeout(160);
  }
  return page.evaluate(() => {
    const w = window as any;
    cancelAnimationFrame(w.__raf);
    const f: number[] = w.__frames.slice(2);
    const total = f.reduce((s, d) => s + d, 0);
    return { frames: f.length, fps: f.length ? Math.round((f.length / total) * 1000) : 0, over33ms: f.filter((d) => d > 33).length, worstMs: Math.round(Math.max(0, ...f)) };
  });
}

async function memory(cdp: CDPSession) {
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = Object.fromEntries(metrics.map((x: any) => [x.name, x.value]));
  return { heapMB: Number((m.JSHeapUsedSize / 1048576).toFixed(1)), nodes: m.Nodes, listeners: m.JSEventListeners };
}

/** Chiude le finestre di benvenuto o delle novità come un visitatore; il clic non entra nell'INP. */
async function dismiss(page: Page) {
  for (let i = 0; i < 3; i++) {
    const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua|Entra)/i }).first();
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => { (window as any).__perf.events = []; });
  return page.evaluate(() => localStorage.getItem("flixit:release-seen") || "");
}

const step = async <T>(fn: () => Promise<T>, ms = 30_000): Promise<T | { error: string }> =>
  Promise.race([fn().catch((e) => ({ error: String(e).slice(0, 160) })), new Promise<{ error: string }>((r) => setTimeout(() => r({ error: "oltre " + ms / 1000 + " s" }), ms))]);

async function measure(context: BrowserContext, base: string, profile: keyof typeof PROFILES, seen: (v: string) => void) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (PROFILES[profile].cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: PROFILES[profile].cpu });
  const net = await network(cdp);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));
  const mobile = profile === "android";
  const out: any = {};

  // 1. Home: caricamento e 30 s di permanenza (l'anteprima in copertina parte in questo intervallo).
  await page.goto(base + "/", { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(4000);
  out.home = { load: await loadMetrics(page) };
  seen(await dismiss(page));
  await page.waitForTimeout(26_000);
  out.home.dati30s = net.take();
  out.home.video = await page.evaluate(() => Array.from(document.querySelectorAll("video")).map((v) => ({ playing: !v.paused, w: v.videoWidth, h: v.videoHeight })));
  out.memoriaIniziale = await memory(cdp);

  // 2. Scorrimento della home.
  out.scorrimento = await step(() => fps(page, 14, mobile));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
  await page.waitForTimeout(800);

  // 3. Interazioni: frecce del carosello, ricerca, menu, apertura di una scheda.
  out.passi = {};
  if (!mobile) {
    out.passi.carosello = await step(async () => {
      const next = page.getByRole("button", { name: "Altri titoli" }).first();
      await next.scrollIntoViewIfNeeded();
      for (let i = 0; i < 3; i++) { await next.click(); await page.waitForTimeout(500); }
      return "ok";
    });
    out.passi.menu = await step(async () => {
      await page.getByRole("button", { name: "Apri il menu delle sezioni" }).click();
      await page.waitForTimeout(500);
      await page.keyboard.press("Escape");
      return "ok";
    });
  }
  out.passi.ricerca = await step(async () => {
    const t0 = Date.now();
    const open = page.getByRole("button", { name: "Cerca", exact: true }).first();
    if (await open.isVisible().catch(() => false)) await open.click();
    else await page.getByTestId("global-mobile-bottom-nav").getByRole("link", { name: /cerca/i }).first().click().catch(() => {});
    const box = page.getByTestId("search-input").first();
    await box.click();
    await page.keyboard.type("dune", { delay: 90 });
    const first = page.locator('[data-testid^="search-result-"]').first();
    await first.waitFor({ timeout: 20_000 });
    const ms = Date.now() - t0;
    await first.click();
    await page.waitForURL(/\/browse\/(movie|tv)\/\d+/, { timeout: 20_000 });
    return { msToResults: ms };
  }, 45_000);
  out.inpHome = await interactions(page);

  // 4. Scheda: caricamento diretto, 30 s di permanenza, play del video nella sezione «Trailer e video».
  await page.goto(base + DETAIL, { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(4000);
  out.scheda = { load: await loadMetrics(page) };
  await dismiss(page);
  await page.waitForTimeout(26_000);
  out.scheda.dati30s = net.take();
  out.passi.play = await step(async () => {
    const section = page.getByTestId("detail-videos");
    await section.scrollIntoViewIfNeeded();
    const t0 = Date.now();
    await page.getByTestId("dc-play").click();
    await page.waitForFunction(() => { const v = document.querySelector(".dc-player video") as HTMLVideoElement | null; return !!v && v.currentTime > 0.2; }, null, { timeout: 25_000 });
    return { msToPlay: Date.now() - t0 };
  });
  await page.waitForTimeout(8000);
  out.scheda.datiConPlay = net.take();
  out.inpScheda = await interactions(page);

  // 5. Uso prolungato: 8 navigazioni interne tra home e scheda.
  out.prolungato = await step(async () => {
    for (let i = 0; i < 4; i++) {
      await page.goto(base + "/", { waitUntil: "load" });
      await page.waitForTimeout(2500);
      await page.goto(base + DETAIL, { waitUntil: "load" });
      await page.waitForTimeout(2500);
    }
    return { memoria: await memory(cdp), dati: net.take() };
  }, 120_000);

  out.erroriJs = errors;
  await page.close();
  return out;
}

test("confronto prestazioni prima/dopo", async () => {
  test.setTimeout(3 * 60 * 60 * 1000);
  const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  const seenBy: Record<string, string> = {};
  const report: any = { startedAt: new Date().toISOString(), targets: TARGETS, rounds: ROUNDS, runs: [] };
  const save = () => writeFileSync(path.join(OUT, "perf.json"), JSON.stringify(report, null, 1));
  for (let round = 1; round <= ROUNDS; round++) {
    for (const profile of Object.keys(PROFILES) as (keyof typeof PROFILES)[]) {
      // A turno: l'ordine si inverte a ogni giro, così nessuno dei due parte sempre per primo.
      const order = round % 2 ? TARGETS : [...TARGETS].reverse();
      for (const target of order) {
        const context = await browser.newContext({ ...PROFILES[profile].options, locale: "it-IT", timezoneId: "Europe/Rome" });
        await context.addInitScript(INIT, seenBy[target.label] || "");
        const result = await step(() => measure(context, target.url, profile, (v) => { if (v) seenBy[target.label] = v; }), 15 * 60_000);
        report.runs.push({ round, profile, target: target.label, result });
        save();
        await context.close();
      }
    }
  }
  report.finishedAt = new Date().toISOString();
  save();
  await browser.close();
});
