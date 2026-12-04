import { test, type Page, type CDPSession } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Sessione lunga (12 giri: home, anteprima di una card, scorrimento, scheda con trailer e playlist,
 * catalogo, ricerca). A ogni giro: memoria dopo la pulizia, nodi, ascoltatori, documenti, <video>
 * presenti e in riproduzione, MediaSource aperte, timer attivi. Poi le richieste che restano dopo
 * aver lasciato una pagina con video e con la scheda nascosta.
 */
const OUT = path.join(__dirname, "..", "verifica-out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:8788";
const ROUNDS = Number(process.env.ROUNDS || 12);
const MEDIA = /\.m3u8|itunes-assets|videoplayback|googlevideo|\.ts(\?|$)|\.m4s|\.mp4/;

const INSTRUMENT = () => {
  const w = window as any;
  const s = (w.__res = { msOpen: 0, msCreated: 0, intervals: new Set<number>() });
  try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", "9.9.9"); } catch { /* */ }
  const MS = w.MediaSource;
  if (MS) {
    w.MediaSource = class extends MS {
      constructor() {
        super();
        s.msCreated++; s.msOpen++;
        let closed = false;
        this.addEventListener("sourceclose", () => { if (!closed) { closed = true; s.msOpen--; } });
      }
    };
    w.MediaSource.isTypeSupported = MS.isTypeSupported.bind(MS);
  }
  const si = window.setInterval.bind(window), ci = window.clearInterval.bind(window);
  (window as any).setInterval = (fn: any, ms?: number, ...a: any[]) => { const id = si(fn, ms, ...a); s.intervals.add(id); return id; };
  (window as any).clearInterval = (id: number) => { s.intervals.delete(id); return ci(id); };
};

async function dismiss(page: Page) {
  for (let i = 0; i < 3; i++) {
    const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua)/i }).first();
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

async function snapshot(page: Page, cdp: CDPSession) {
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  await page.waitForTimeout(300);
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = Object.fromEntries(metrics.map((x: any) => [x.name, x.value]));
  const dom = await page.evaluate(() => {
    const s = (window as any).__res;
    const videos = Array.from(document.querySelectorAll("video"));
    return {
      videos: videos.length, playing: videos.filter((v) => !v.paused).length,
      players: document.querySelectorAll('[data-testid="trailer-player"]').length,
      iframes: document.querySelectorAll("iframe").length,
      mediaSourceOpen: s.msOpen, mediaSourceCreated: s.msCreated, intervals: s.intervals.size,
    };
  });
  return { heapMB: Number((m.JSHeapUsedSize / 1048576).toFixed(2)), nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents, frames: m.Frames, ...dom };
}

async function mediaRequestsDuring(page: Page, ms: number) {
  const seen: string[] = [];
  const on = (r: any) => { if (MEDIA.test(r.url())) seen.push(r.url().slice(0, 100)); };
  page.on("request", on);
  await page.waitForTimeout(ms);
  page.off("request", on);
  return seen;
}

test("sessione lunga: memoria, player e richieste residue", async ({ page, context }, info) => {
  test.setTimeout(60 * 60 * 1000);
  await context.addInitScript(INSTRUMENT);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  const mobile = info.project.name !== "desktop";
  const report: any = { project: info.project.name, base: BASE, rounds: [], checks: {} };
  const save = () => writeFileSync(path.join(OUT, `memoria-${info.project.name}.json`), JSON.stringify(report, null, 1));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));

  // Prima pagina caricata per intero, poi solo navigazioni interne (come un visitatore che clicca):
  // è lì che si accumulerebbero memoria, player e ascoltatori non liberati.
  let loaded = false;
  const go = async (url: string, wait = 5000) => {
    if (!loaded) {
      await page.goto(BASE + url, { waitUntil: "load", timeout: 60_000 });
      loaded = true;
      await page.waitForTimeout(1200);
      await dismiss(page);
    } else {
      await page.evaluate((u) => { history.pushState({}, "", u); window.dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }, url);
    }
    await page.waitForTimeout(wait);
  };
  const step = async (fn: () => Promise<any>) => fn().catch((e) => ({ error: String(e).slice(0, 160) }));

  await go("/", 8000);
  report.start = await snapshot(page, cdp);
  for (let round = 1; round <= ROUNDS; round++) {
    const r: any = { round };
    await go("/", 9000);
    r.homePlaying = (await snapshot(page, cdp)).playing;
    if (!mobile) {
      r.hover = await step(async () => {
        const card = page.locator('[data-testid^="video-card-image-"], .netflix-standard-card-root').nth(2);
        await card.scrollIntoViewIfNeeded();
        await card.hover();
        await page.waitForTimeout(11_000);
        const s = await snapshot(page, cdp);
        await page.mouse.move(5, 5);
        await page.waitForTimeout(1500);
        const which = await page.evaluate(() => Array.from(document.querySelectorAll("video")).map((v) => ({ playing: !v.paused, hero: !!v.closest('[data-testid="hero-trailer"]') })));
        return { playingWhileHover: s.playing, players: s.players, videos: which, after: (await snapshot(page, cdp)).playing };
      });
    }
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(150); }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1500);
    await go("/browse/movie/438631", 9000);
    r.detail = await step(async () => {
      await page.getByTestId("detail-videos").scrollIntoViewIfNeeded();
      await page.getByTestId("dc-play").click();
      await page.waitForTimeout(4000);
      const s1 = await snapshot(page, cdp);
      const items = page.getByTestId("dc-qitem");
      if ((await items.count()) > 1) { await items.nth(1).click(); await page.waitForTimeout(3000); }
      const s2 = await snapshot(page, cdp);
      return { playingAfterPlay: s1.playing, videosAfterPlay: s1.videos, playingAfterSecond: s2.playing, iframes: s2.iframes };
    });
    await go("/archivio", 3000);
    await go("/privacy", 1500);
    r.snapshot = await snapshot(page, cdp);
    report.rounds.push(r);
    save();
  }

  // Richieste residue: dalla scheda con trailer in corso a una pagina senza video.
  await go("/browse/movie/438631", 10000);
  await go("/privacy", 0);
  report.checks.mediaAfterLeaving = await mediaRequestsDuring(page, 8000);
  report.checks.afterLeaving = await snapshot(page, cdp);
  // Scheda nascosta: il trailer deve fermarsi e smettere di scaricare.
  await go(mobile ? "/browse/movie/438631" : "/", 10000);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(3000); // il frammento già richiesto può finire
  report.checks.mediaWhileHidden = await mediaRequestsDuring(page, 10000);
  report.checks.playingWhileHidden = await page.evaluate(() => Array.from(document.querySelectorAll("video")).filter((v) => !v.paused).length);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(4000);
  report.checks.playingAfterVisible = await page.evaluate(() => Array.from(document.querySelectorAll("video")).filter((v) => !v.paused).length);
  report.end = await snapshot(page, cdp);
  report.pageErrors = errors;
  save();
});
