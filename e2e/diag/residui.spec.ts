import { test, chromium, webkit, devices, type Page, type Browser } from "@playwright/test";

/**
 * Verifica dei problemi residui sul sito pubblico (sola lettura, nessun accesso):
 *  1. anteprime automatiche sui telefoni (copertina della home e della scheda);
 *  2. avvio manuale del player della scheda su tablet;
 *  3. compatibilità con Safari: formati supportati e trailer che non partivano (Interstellar).
 * Stampa nel log una riga JSON per prova. Simulazione: Chromium e WebKit di Playwright su Linux.
 */
const BASE = process.env.BASE_URL || "https://doveguardarlo.eu";

const PROFILES: Record<string, { engine: "chromium" | "webkit"; use: any }> = {
  android: { engine: "chromium", use: devices["Pixel 7"] },
  iphone: { engine: "webkit", use: devices["iPhone 14"] },
  ipad: { engine: "webkit", use: devices["iPad (gen 7) landscape"] },
  "safari-desktop": { engine: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } } },
};

const log = (row: any) => console.log("RESIDUI " + JSON.stringify(row));

async function open(browser: Browser, profile: string) {
  const ctx = await browser.newContext({ ...PROFILES[profile].use, locale: "it-IT" });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("dg:welcome-seen-v3", "1");
      localStorage.setItem("flixit:release-seen", "9.9.9");
    } catch { /* */ }
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  return { ctx, page, errors };
}

const videos = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll("video")).map((v) => {
  const r = v.getBoundingClientRect();
  let aq: any = null; try { aq = v.dataset.aq ? JSON.parse(v.dataset.aq) : null; } catch { /* */ }
  return {
    testid: v.dataset.testid || v.closest("[data-testid]")?.getAttribute("data-testid") || null,
    visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight,
    box: `${Math.round(r.width)}x${Math.round(r.height)}`, paused: v.paused, t: Number(v.currentTime.toFixed(1)),
    decoded: `${v.videoWidth}x${v.videoHeight}`, src: (v.currentSrc || "").slice(0, 30), aq: aq && { ceiling: aq.ceiling, playing: aq.playing, reasons: aq.reasons },
  };
}));

async function heroChecks(browser: Browser, profile: string) {
  const { ctx, page, errors } = await open(browser, profile);
  try {
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.waitForTimeout(12_000);
    const home = {
      mobileHero: await page.locator('[data-testid="mobile-hero"]').count(),
      posterHero: await page.locator('[data-testid="mobile-hero"] img').count(),
      videos: await videos(page),
    };
    await page.goto(BASE + "/browse/movie/438631", { waitUntil: "load" });
    await page.waitForTimeout(15_000);
    const scheda = { videos: await videos(page) };
    const env = await page.evaluate(() => ({
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      saveData: (navigator as any).connection?.saveData ?? null,
      cores: navigator.hardwareConcurrency, memory: (navigator as any).deviceMemory ?? null,
    }));
    log({ prova: "anteprime-automatiche", profile, home, scheda, env, errors });
  } catch (e: any) {
    log({ prova: "anteprime-automatiche", profile, errore: String(e?.message || e).slice(0, 300), errors });
  }
  await ctx.close();
}

async function manualPlay(browser: Browser, profile: string, id: number) {
  const { ctx, page, errors } = await open(browser, profile);
  const row: any = { prova: "avvio-manuale", profile, id };
  try {
    await page.goto(`${BASE}/browse/movie/${id}`, { waitUntil: "domcontentloaded" });
    await page.locator("h1").first().waitFor({ timeout: 60_000 });
    const section = page.getByTestId("detail-videos");
    await section.waitFor({ timeout: 40_000 });
    await section.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="dc-play"]').length > 0, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const play = page.getByTestId("dc-play").first();
    await play.scrollIntoViewIfNeeded();
    row.pulsante = await play.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const top = document.elementFromPoint(cx, cy) as HTMLElement | null;
      const desc = (el: HTMLElement | null) => el ? `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.dataset.testid ? "[" + el.dataset.testid + "]" : ""}.${String(el.className || "").toString().split(" ").slice(0, 2).join(".")}` : null;
      const st = getComputedStyle(b);
      return { box: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`, viewport: `${innerWidth}x${innerHeight}`,
        inViewport: r.top >= 0 && r.bottom <= innerHeight, alPunto: desc(top), coperto: !!top && top !== b && !b.contains(top),
        pointerEvents: st.pointerEvents, opacity: st.opacity, visibility: st.visibility };
    });
    const t0 = Date.now();
    row.clickNormale = await play.click({ timeout: 10_000 }).then(() => "ok").catch((e) => String(e.message).split("\n").filter((l) => /intercept|not stable|not visible|outside|detached|waiting/.test(l)).slice(-3).join(" | ").slice(0, 300));
    if (row.clickNormale !== "ok") {
      row.tapTouch = await play.tap({ timeout: 8_000 }).then(() => "ok").catch((e) => String(e.message).split("\n")[0].slice(0, 160));
      if (row.tapTouch !== "ok") row.clickJs = await play.evaluate((b: HTMLElement) => { b.click(); return "ok"; }).catch((e) => String(e).slice(0, 120));
    }
    const ok = await page.waitForFunction(() => {
      const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]');
      return !!v && v.currentTime > 0.5 && !v.paused;
    }, null, { timeout: 30_000 }).then(() => true).catch(() => false);
    row.riproduzione = ok; row.ms = Date.now() - t0;
    row.video = await page.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]');
      if (!v) return null;
      const d: any = v.dataset;
      const levels = String(d.levels || "").split(" ").filter(Boolean);
      return { decoded: `${v.videoWidth}x${v.videoHeight}`, t: Number(v.currentTime.toFixed(1)), duration: v.duration, paused: v.paused, readyState: v.readyState,
        error: v.error ? v.error.code : null, livello: d.level ?? null, livelloCodec: d.level != null ? levels[Number(d.level)] || null : null,
        lastError: d.lastError || null, errors: String(d.errors || "").slice(-200), nativo: !String(v.currentSrc || "").startsWith("blob:") };
    });
  } catch (e: any) {
    row.errore = String(e?.message || e).slice(0, 300);
  }
  row.errors = errors;
  log(row);
  await ctx.close();
}

async function formats(browser: Browser, profile: string) {
  const { ctx, page } = await open(browser, profile);
  await page.goto(BASE + "/privacy", { waitUntil: "load" });
  const f = await page.evaluate(() => {
    const v = document.createElement("video");
    const MS: any = (window as any).ManagedMediaSource || (window as any).MediaSource;
    const t = (c: string) => (MS && MS.isTypeSupported ? MS.isTypeSupported(c) : null);
    return {
      hlsNativo: v.canPlayType("application/vnd.apple.mpegurl"), mediaSource: !!(window as any).MediaSource, managedMediaSource: !!(window as any).ManagedMediaSource,
      aac: t('audio/mp4; codecs="mp4a.40.2"'), ac3: t('audio/mp4; codecs="ac-3"'), ec3: t('audio/mp4; codecs="ec-3"'),
      h264: t('video/mp4; codecs="avc1.640028"'), hevc: t('video/mp4; codecs="hvc1.1.6.L120.90"'), ua: navigator.userAgent.slice(0, 120),
    };
  });
  log({ prova: "formati", profile, ...f });
  await ctx.close();
}

test("problemi residui", async () => {
  test.setTimeout(900_000);
  const engines = { chromium: await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }), webkit: await webkit.launch() };
  for (const p of ["android", "iphone", "ipad"]) await heroChecks(engines[PROFILES[p].engine], p);
  for (const p of ["ipad", "iphone", "android", "safari-desktop"]) await manualPlay(engines[PROFILES[p].engine], p, 438631);
  for (const p of ["iphone", "safari-desktop", "android"]) await manualPlay(engines[PROFILES[p].engine], p, 157336);
  for (const p of ["iphone", "ipad", "safari-desktop", "android"]) await formats(engines[PROFILES[p].engine], p);
  await engines.chromium.close(); await engines.webkit.close();
});
