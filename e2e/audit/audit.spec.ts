import { test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Audit di produzione in sola lettura. Ogni progetto (desktop, android, iphone, tablet, tv) scrive
 * audit-out/<progetto>.json con misure grezze e audit-out/<progetto>-*.png con le schermate.
 * Nessuna asserzione blocca il giro: un problema diventa un dato nel report, non un test rosso.
 */
const OUT = path.join(__dirname, "..", "audit-out");
mkdirSync(OUT, { recursive: true });
const DETAIL_WITH_TRAILER = "/browse/movie/438631"; // Dune: trailer diretto Apple verificato nel censimento
const DETAIL_SERIES = "/browse/tv/1396"; // Breaking Bad: solo video YouTube
let RELEASE_SEEN = process.env.RELEASE_SEEN || "";

type Req = { url: string; host: string; type: string; status: number; bytes: number; cache: string; ms: number; failed?: string };

function watch(page: Page) {
  const reqs: Req[] = [];
  const consoleMsgs: { type: string; text: string }[] = [];
  const pageErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") consoleMsgs.push({ type: m.type(), text: m.text().slice(0, 300) }); });
  page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 300)));
  page.on("requestfinished", async (r) => {
    try {
      const res = await r.response();
      const sizes = await r.sizes().catch(() => null);
      const t = r.timing();
      reqs.push({
        url: r.url().slice(0, 200), host: new URL(r.url()).hostname, type: r.resourceType(), status: res?.status() ?? 0,
        bytes: (sizes?.responseBodySize ?? 0) + (sizes?.responseHeadersSize ?? 0), cache: res?.headers()["cache-control"] || "",
        ms: Math.round(t.responseEnd > 0 ? t.responseEnd : 0),
      });
    } catch { /* richiesta chiusa */ }
  });
  page.on("requestfailed", (r) => reqs.push({ url: r.url().slice(0, 200), host: new URL(r.url()).hostname, type: r.resourceType(), status: 0, bytes: 0, cache: "", ms: 0, failed: r.failure()?.errorText || "failed" }));
  return { reqs, consoleMsgs, pageErrors };
}

async function vitals(page: Page) {
  return page.evaluate(async () => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const lcp = await new Promise<number>((resolve) => {
      let v = 0;
      try { new PerformanceObserver((l) => { const e = l.getEntries(); v = e[e.length - 1].startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); } catch { /* WebKit */ }
      setTimeout(() => resolve(Math.round(v)), 500);
    });
    let cls = 0;
    try { cls = (performance.getEntriesByType("layout-shift") as any[]).reduce((s, e) => s + (e.hadRecentInput ? 0 : e.value), 0); } catch { /* */ }
    const longTasks = await new Promise<number[]>((resolve) => {
      const out: number[] = [];
      try { new PerformanceObserver((l) => l.getEntries().forEach((e) => out.push(e.duration))).observe({ type: "longtask", buffered: true }); } catch { /* */ }
      setTimeout(() => resolve(out), 300);
    });
    const fcp = (performance.getEntriesByName("first-contentful-paint")[0] as any)?.startTime || 0;
    return {
      ttfb: Math.round(nav?.responseStart || 0), fcp: Math.round(fcp), lcp, cls: Number(cls.toFixed(4)),
      domContentLoaded: Math.round(nav?.domContentLoadedEventEnd || 0), load: Math.round(nav?.loadEventEnd || 0),
      tbtApprox: Math.round(longTasks.reduce((s, d) => s + Math.max(0, d - 50), 0)), longTasks: longTasks.length,
    };
  });
}

async function images(page: Page) {
  return page.evaluate(() => {
    const dpr = window.devicePixelRatio || 1;
    const rows = Array.from(document.images).filter((img) => {
      const r = img.getBoundingClientRect();
      return img.complete && img.naturalWidth > 0 && r.width > 20 && r.bottom > 0 && r.top < innerHeight * 2;
    }).map((img) => {
      const r = img.getBoundingClientRect();
      const need = r.width * dpr;
      return { src: (img.currentSrc || img.src).slice(-70), natural: img.naturalWidth, shown: Math.round(r.width), ratio: Number((img.naturalWidth / Math.max(1, need)).toFixed(2)), lazy: img.loading, alt: img.hasAttribute("alt") };
    });
    return {
      count: rows.length,
      oversized: rows.filter((r) => r.ratio > 2).length,
      undersized: rows.filter((r) => r.ratio < 0.75).length,
      noAlt: rows.filter((r) => !r.alt).length,
      formats: rows.reduce((m: Record<string, number>, r) => { const ext = (r.src.match(/\.(jpe?g|png|webp|avif|svg)/i)?.[1] || "altro").toLowerCase(); m[ext] = (m[ext] || 0) + 1; return m; }, {}),
      worstOversized: rows.sort((a, b) => b.ratio - a.ratio).slice(0, 4),
    };
  });
}

function summarize(reqs: Req[]) {
  const by = (key: (r: Req) => string) => reqs.reduce((m: Record<string, { n: number; kb: number }>, r) => {
    const k = key(r); m[k] = m[k] || { n: 0, kb: 0 }; m[k].n += 1; m[k].kb += r.bytes / 1024; return m;
  }, {});
  const round = (o: Record<string, { n: number; kb: number }>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { n: v.n, kb: Math.round(v.kb) }]));
  const cacheOf = (pred: (r: Req) => boolean) => Array.from(new Set(reqs.filter(pred).map((r) => r.cache || "(nessuna)"))).slice(0, 4);
  return {
    total: reqs.length, kb: Math.round(reqs.reduce((s, r) => s + r.bytes, 0) / 1024),
    byType: round(by((r) => r.type)), byHost: round(by((r) => r.host)),
    failed: reqs.filter((r) => r.failed || r.status >= 400).map((r) => ({ url: r.url, status: r.status, err: r.failed })).slice(0, 15),
    cache: {
      html: cacheOf((r) => r.type === "document"),
      js: cacheOf((r) => r.type === "script" && r.url.includes("/static/")),
      css: cacheOf((r) => r.type === "stylesheet"),
      fonts: cacheOf((r) => r.type === "font"),
      tmdbImages: cacheOf((r) => r.host === "image.tmdb.org"),
      api: cacheOf((r) => r.url.includes("/api/public/")),
    },
    slowest: [...reqs].sort((a, b) => b.ms - a.ms).slice(0, 5).map((r) => ({ url: r.url, ms: r.ms, type: r.type })),
  };
}

async function settle(page: Page, ms = 2500) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: path.join(OUT, `${info.project.name}-${name}.png`), fullPage: false }).catch(() => {});
}

async function axe(page: Page) {
  try {
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help }));
  } catch (e) { return [{ id: "axe-error", impact: "n/a", nodes: 0, help: String(e).slice(0, 120) }]; }
}

async function motion(page: Page) {
  return page.evaluate(() => {
    const running = document.getAnimations().filter((a) => a.playState === "running");
    const long = running.filter((a) => {
      const t = a.effect?.getTiming();
      return t && (t.iterations === Infinity || Number(t.duration) > 200);
    });
    return { runningAnimations: running.length, longOrInfinite: long.length, samples: long.slice(0, 5).map((a: any) => (a.animationName || a.transitionProperty || a.constructor.name) + " @ " + ((a.effect?.target as Element)?.className?.toString().slice(0, 40) || "")) };
  });
}

/** Prova un video in pagina: avvio, buffering, errori, controlli, risoluzione mostrata. */
async function probeVideo(page: Page, selector = "video") {
  return page.evaluate(async (sel) => {
    const v = Array.from(document.querySelectorAll<HTMLVideoElement>(sel)).find((x) => x.isConnected);
    if (!v) return { present: false };
    const t0 = performance.now();
    const events: Record<string, number> = { waiting: 0, stalled: 0, error: 0 };
    ["waiting", "stalled", "error"].forEach((e) => v.addEventListener(e, () => { events[e] += 1; }));
    const firstPlay = await new Promise<number>((resolve) => {
      if (!v.paused && v.currentTime > 0) return resolve(0);
      const done = () => resolve(Math.round(performance.now() - t0));
      v.addEventListener("playing", done, { once: true });
      if (v.paused) { v.muted = true; v.play().catch(() => {}); }
      setTimeout(() => resolve(-1), 20_000);
    });
    await new Promise((r) => setTimeout(r, 8000));
    const played = v.currentTime;
    v.pause();
    const pausedOk = v.paused;
    v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    const resumed = !v.paused;
    v.volume = 0.5; v.muted = false;
    const volumeOk = Math.abs(v.volume - 0.5) < 0.01;
    try { v.currentTime = Math.min((v.duration || 60) - 5, played + 20); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 2500));
    const seekedTo = v.currentTime;
    v.muted = true; v.pause();
    return {
      present: true, src: (v.currentSrc || v.src || "").slice(0, 120), timeToPlayingMs: firstPlay, secondsPlayed: Number(played.toFixed(1)),
      videoWidth: v.videoWidth, videoHeight: v.videoHeight, events, pausedOk, resumed, volumeOk,
      seekOk: seekedTo > played + 5, error: v.error ? v.error.code : null, controls: v.controls,
      textTracks: Array.from(v.textTracks || []).map((t) => `${t.kind}:${t.language}`),
      fullscreenSupported: !!(document.fullscreenEnabled || (v as any).webkitSupportsFullscreen),
    };
  }, selector);
}

function seenScript(page: Page) {
  return page.addInitScript((version) => {
    try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", version); } catch { /* */ }
  }, RELEASE_SEEN);
}

test("audit di produzione", async ({ page, browserName }, info) => {
  const report: any = { project: info.project.name, browser: browserName, viewport: page.viewportSize(), startedAt: new Date().toISOString(), pages: {} };
  const save = () => writeFileSync(path.join(OUT, `${info.project.name}.json`), JSON.stringify(report, null, 1));

  // 1. Prima visita (finestre di benvenuto comprese), senza cache.
  {
    const w = watch(page);
    const res = await page.goto("/", { waitUntil: "domcontentloaded" });
    await settle(page);
    report.firstVisit = { status: res?.status(), vitals: await vitals(page), dialogs: await page.locator("[role=dialog]").count() };
    await shot(page, info, "prima-visita");
    report.firstVisit.requests = summarize(w.reqs);
    report.firstVisit.console = w.consoleMsgs.slice(0, 20);
    report.firstVisit.pageErrors = w.pageErrors;
    // Chiude le finestre come farebbe un visitatore: da qui in poi il sito ricorda la versione vista.
    for (let i = 0; i < 3; i++) {
      const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua|Entra)/i }).first();
      if (!(await btn.isVisible().catch(() => false))) break;
      await btn.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
    RELEASE_SEEN = RELEASE_SEEN || (await page.evaluate(() => localStorage.getItem("flixit:release-seen") || "")) || "0";
    report.firstVisit.releaseSeen = RELEASE_SEEN;
  }
  save();

  await seenScript(page);
  const visit = async (key: string, url: string, extra?: (p: Page) => Promise<any>) => {
    const w = watch(page);
    const t0 = Date.now();
    let status = 0;
    try {
      const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
      status = res?.status() ?? 0;
      await settle(page);
      const entry: any = { url, status, wallMs: Date.now() - t0, vitals: await vitals(page), images: await images(page), motion: await motion(page) };
      entry.axe = await Promise.race([axe(page), new Promise<any[]>((r) => setTimeout(() => r([{ id: "axe-timeout", impact: "n/a", nodes: 0, help: "oltre 60 s" }]), 60_000))]);
      entry.overflowX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      entry.robots = await page.locator('meta[name="robots"]').getAttribute("content").catch(() => null);
      entry.title = await page.title();
      if (extra) entry.extra = await Promise.race([
        extra(page).catch((e) => ({ error: String(e).slice(0, 200) })),
        new Promise((r) => setTimeout(() => r({ error: "passaggio oltre 90 s" }), 90_000)),
      ]);
      await shot(page, info, key);
      entry.requests = summarize(w.reqs);
      entry.console = w.consoleMsgs.slice(0, 20);
      entry.pageErrors = w.pageErrors;
      report.pages[key] = entry;
    } catch (e) {
      report.pages[key] = { url, status, error: String(e).slice(0, 300), console: w.consoleMsgs.slice(0, 10), pageErrors: w.pageErrors };
    }
    save();
  };

  // 2. Home: anteprima in copertina (se parte) e navigazione da tastiera/telecomando.
  await visit("home", "/", async (p) => {
    const hero = await probeVideo(p, "[data-testid=hero-trailer] video, .netflix-hero video, video").catch(() => null);
    const focusable = await p.evaluate(() => document.querySelectorAll('a[href^="/browse/"]').length);
    return { heroVideo: hero, cardLinks: focusable, tv: await p.evaluate(() => document.documentElement.classList.contains("is-tv")) };
  });

  // 3. Ricerca: tempo fino ai risultati.
  await visit("ricerca", "/", async (p) => {
    const t0 = Date.now();
    const open = p.getByRole("button", { name: /cerca/i }).first();
    if (await open.isVisible().catch(() => false)) await open.click();
    const box = p.getByRole("searchbox").or(p.locator('input[type="search"], input[placeholder*="erca"]')).first();
    await box.fill("dune");
    const first = p.locator('[data-testid^="search-result-"]').first();
    await first.waitFor({ timeout: 20_000 });
    const ms = Date.now() - t0;
    const n = await p.locator('[data-testid^="search-result-"]').count();
    await first.click();
    await p.waitForURL(/\/browse\/(movie|tv)\/\d+/, { timeout: 20_000 });
    return { results: n, msToResults: ms, openedDetail: p.url() };
  });

  // 4. Scheda con trailer diretto: playlist, avvio, buffering, controlli.
  await visit("dettaglio-film", DETAIL_WITH_TRAILER, async (p) => {
    const section = p.getByTestId("detail-videos");
    const has = await section.count();
    if (!has) return { videosSection: false };
    await section.scrollIntoViewIfNeeded();
    const items = await p.locator(".dc-qitem").count();
    const cover = p.locator(".dc-player__cover").first();
    if (await cover.isVisible().catch(() => false)) await cover.click();
    await p.waitForTimeout(500);
    const iframe = await p.locator(".dc-player iframe").count();
    const video = iframe ? { youtubeIframe: true } : await probeVideo(p, ".dc-player video");
    await shot(p, info, "dettaglio-film-video");
    return { videosSection: true, playlistItems: items, firstItem: video };
  });

  // 5. Scheda serie: solo video YouTube.
  await visit("dettaglio-serie", DETAIL_SERIES, async (p) => ({
    videosSection: await p.getByTestId("detail-videos").count(),
    playlistItems: await p.locator(".dc-qitem").count(),
  }));

  // 6. Catalogo con filtro.
  await visit("catalogo", "/archivio", async (p) => {
    const before = await p.locator('a[href^="/browse/"]').count();
    return { cards: before };
  });

  // 7. Piattaforme e una pagina piattaforma.
  await visit("piattaforme", "/piattaforme", async (p) => ({ links: await p.locator('a[href^="/piattaforma/"]').count() }));
  await visit("piattaforma", "/piattaforma/netflix", async (p) => ({ cards: await p.locator('a[href^="/browse/"]').count() }));

  // 8. Privacy e 404.
  await visit("privacy", "/privacy");
  await visit("404", "/pagina-che-non-esiste-audit");

  // 9. Movimento ridotto: stessa home con prefers-reduced-motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await visit("home-movimento-ridotto", "/", async (p) => ({
    smoothScroll: await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior),
    heroAutoplay: await p.evaluate(() => Array.from(document.querySelectorAll("video")).some((v) => !v.paused)),
  }));
  await page.emulateMedia({ reducedMotion: null });

  // 10. Seconda visita: cosa arriva dalla cache.
  {
    const w = watch(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await settle(page);
    report.repeatVisit = { vitals: await vitals(page), requests: summarize(w.reqs) };
  }
  report.finishedAt = new Date().toISOString();
  save();
});
