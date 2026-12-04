import { test, chromium, devices, type Page, type BrowserContext } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Qualità adattiva dei trailer sull'anteprima (simulazione, non dispositivi reali).
 * Per ogni scenario si campiona ogni secondo: decisione del motore (`video.dataset.aq`), livello in
 * riproduzione, risoluzione decodificata, tempo di riproduzione, eventi `waiting`, fotogrammi persi
 * e byte ricevuti (CDP). Rete e CPU sono rallentate con CDP.
 */
const OUT = path.join(__dirname, "..", "verifica-out", "adattiva");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "https://lavoro-video.flixit-a28.pages.dev";
const MBPS = (n: number) => (n * 1_000_000) / 8;
const FAST = { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: -1 };
const net = (mbps: number, latency = 60) => ({ offline: false, latency, downloadThroughput: MBPS(mbps), uploadThroughput: MBPS(Math.max(mbps / 4, 0.5)) });

const DESKTOP = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };
const PHONE = { ...devices["Pixel 7"] };

type Phase = { seconds: number; network?: any; label: string };

async function open(browser: any, options: any, pref: string | null) {
  const ctx: BrowserContext = await browser.newContext({ ...options, locale: "it-IT" });
  await ctx.addInitScript((p) => {
    try {
      localStorage.setItem("dg:welcome-seen-v3", "1");
      localStorage.setItem("flixit:release-seen", "9.9.9");
      localStorage.removeItem("dg:bw");
      if (p) localStorage.setItem("dg:video-quality", p);
    } catch { /* */ }
    (window as any).__dgWaiting = 0;
    document.addEventListener("waiting", () => { (window as any).__dgWaiting++; }, true);
  }, pref);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  let bytes = 0;
  cdp.on("Network.dataReceived", (e: any) => { bytes += e.encodedDataLength || e.dataLength || 0; });
  return { ctx, page, cdp, bytes: () => bytes };
}

async function dismiss(page: Page) {
  for (let i = 0; i < 3; i++) {
    const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua)/i }).first();
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click().catch(() => {}); await page.waitForTimeout(400);
  }
}

const sample = (page: Page) => page.evaluate(() => {
  const vs = Array.from(document.querySelectorAll("video")) as HTMLVideoElement[];
  const v = vs.find((x) => x.dataset.aq) || vs.find((x) => !x.paused) || vs[0];
  if (!v) return null;
  const q = (v as any).getVideoPlaybackQuality?.();
  let aq: any = null; try { aq = v.dataset.aq ? JSON.parse(v.dataset.aq) : null; } catch { /* */ }
  return {
    t: Number(v.currentTime.toFixed(2)), paused: v.paused, decoded: `${v.videoWidth}x${v.videoHeight}`,
    dropped: q?.droppedVideoFrames ?? null, total: q?.totalVideoFrames ?? null,
    waiting: (window as any).__dgWaiting, videos: vs.length, aq,
  };
});

async function run(page: Page, cdp: any, bytes: () => number, phases: Phase[]) {
  const timeline: any[] = [];
  let elapsed = 0;
  for (const ph of phases) {
    if (ph.network) await cdp.send("Network.emulateNetworkConditions", ph.network);
    for (let s = 0; s < ph.seconds; s++) {
      await page.waitForTimeout(1000);
      elapsed++;
      const row = await sample(page).catch(() => null);
      timeline.push({ s: elapsed, phase: ph.label, mb: Number((bytes() / 1e6).toFixed(2)), ...(row || {}) });
    }
  }
  return timeline;
}

/** Interruzioni: secondi in cui il video, non in pausa, non è avanzato. */
function summarize(timeline: any[]) {
  let stalls = 0, longest = 0, run = 0;
  for (let i = 1; i < timeline.length; i++) {
    const a = timeline[i - 1], b = timeline[i];
    if (b.paused === false && a.t != null && b.t != null && b.t - a.t < 0.2) { stalls++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  const byPhase: Record<string, any> = {};
  for (const r of timeline) {
    const p = (byPhase[r.phase] ||= { ceilings: new Set(), playing: new Set(), decoded: new Set(), mbStart: r.mb, mbEnd: r.mb });
    if (r.aq?.ceiling) p.ceilings.add(r.aq.ceiling);
    if (r.aq?.playing) p.playing.add(r.aq.playing);
    if (r.decoded && r.decoded !== "0x0") p.decoded.add(r.decoded);
    p.mbEnd = r.mb;
  }
  const phases = Object.fromEntries(Object.entries(byPhase).map(([k, v]: any) => [k, {
    tetto: [...v.ceilings], livelli: [...v.playing], decodificato: [...v.decoded], mb: Number((v.mbEnd - v.mbStart).toFixed(2)),
  }]));
  const last = timeline[timeline.length - 1] || {};
  return {
    secondiFermi: stalls, interruzionePiuLunga: longest, eventiWaiting: last.waiting ?? null,
    fotogrammiPersi: last.dropped ?? null, fotogrammiTotali: last.total ?? null,
    livelloMassimoFonte: timeline.map((r) => r.aq?.top).find(Boolean) || null,
    motivi: [...new Set(timeline.flatMap((r) => r.aq?.reasons || []))], fasi: phases,
  };
}

const SCENARIOS: { name: string; url: string; options: any; pref?: string | null; cpu?: number; manual?: boolean; fullscreen?: boolean; phases: Phase[] }[] = [
  { name: "home-desktop-rete-variabile", url: "/", options: DESKTOP, phases: [
    { label: "veloce", seconds: 25, network: FAST },
    { label: "3-mbps", seconds: 25, network: net(3) },
    { label: "1-mbps", seconds: 20, network: net(1, 150) },
    { label: "veloce-di-nuovo", seconds: 35, network: FAST },
  ] },
  { name: "home-desktop-auto", url: "/", options: DESKTOP, pref: "auto", phases: [{ label: "veloce", seconds: 40, network: FAST }] },
  { name: "home-desktop-massima", url: "/", options: DESKTOP, pref: "max", phases: [{ label: "veloce", seconds: 40, network: FAST }] },
  { name: "home-desktop-risparmio", url: "/", options: DESKTOP, pref: "saver", phases: [{ label: "veloce", seconds: 40, network: FAST }] },
  { name: "home-retina-auto", url: "/", options: { ...DESKTOP, deviceScaleFactor: 2 }, phases: [{ label: "veloce", seconds: 40, network: FAST }] },
  { name: "scheda-telefono-4g", url: "/browse/movie/438631", options: PHONE, phases: [{ label: "4g", seconds: 40, network: net(9, 70) }] },
  { name: "scheda-telefono-cpu-lenta", url: "/browse/movie/438631", options: PHONE, cpu: 6, phases: [{ label: "cpu-6x", seconds: 50, network: FAST }] },
  { name: "scheda-manuale", url: "/browse/movie/438631", options: DESKTOP, manual: true, phases: [{ label: "riquadro", seconds: 25, network: FAST }] },
  { name: "scheda-manuale-schermo-intero", url: "/browse/movie/438631", options: { ...DESKTOP, viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 }, manual: true, fullscreen: true, phases: [{ label: "schermo-intero", seconds: 35, network: FAST }] },
  { name: "scheda-manuale-schermo-intero-parasite", url: "/browse/movie/496243", options: { ...DESKTOP, viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 }, manual: true, fullscreen: true, phases: [{ label: "schermo-intero", seconds: 35, network: FAST }] },
];

test("qualità adattiva dei trailer", async () => {
  test.setTimeout(60 * 60 * 1000);
  const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  const results: any[] = [];
  for (const sc of SCENARIOS) {
    const { ctx, page, cdp, bytes } = await open(browser, sc.options, sc.pref ?? null);
    const result: any = { scenario: sc.name, pref: sc.pref || "auto" };
    try {
      if (sc.cpu) await cdp.send("Emulation.setCPUThrottlingRate", { rate: sc.cpu });
      await page.goto(BASE + sc.url, { waitUntil: "load", timeout: 90_000 });
      await dismiss(page);
      if (sc.manual) {
        const play = page.getByTestId("dc-play").first();
        // La sezione video si monta scorrendo: si scende finché il pulsante compare.
        for (let i = 0; i < 20 && !(await play.isVisible().catch(() => false)); i++) {
          await page.mouse.wheel(0, 700); await page.waitForTimeout(500);
        }
        await play.scrollIntoViewIfNeeded({ timeout: 30_000 });
        await play.click({ timeout: 30_000 });
        await page.waitForSelector('[data-testid="dc-video"] video, video[data-testid="dc-video"]', { timeout: 30_000 }).catch(() => {});
        if (sc.fullscreen) {
          await page.waitForTimeout(3000);
          result.schermoIntero = await page.evaluate(async () => {
            const v = document.querySelector('[data-testid="dc-video"]') as any;
            const el = v?.closest?.(".dc-stream") || v;
            try { await el.requestFullscreen(); return !!document.fullscreenElement; } catch (e: any) { return "errore: " + e?.message; }
          });
        }
      } else {
        await page.waitForFunction(() => Array.from(document.querySelectorAll("video")).some((v) => !v.paused && v.currentTime > 0.5), null, { timeout: 60_000 }).catch(() => {});
      }
      const timeline = await run(page, cdp, bytes, sc.phases);
      Object.assign(result, summarize(timeline));
      writeFileSync(path.join(OUT, `${sc.name}.timeline.json`), JSON.stringify(timeline, null, 1));
    } catch (e: any) {
      result.errore = String(e?.message || e).slice(0, 300);
    }
    results.push(result);
    writeFileSync(path.join(OUT, "riepilogo.json"), JSON.stringify(results, null, 1));
    await ctx.close();
  }
  await browser.close();
});
