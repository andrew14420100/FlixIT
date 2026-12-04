import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Player con playlist della scheda, provato sullo stack locale (backend + sito) con le fonti vere.
 * Ogni dispositivo scrive video-out/<progetto>.json e le schermate dei passaggi principali.
 */
const OUT = path.join(__dirname, "..", "video-out");
mkdirSync(OUT, { recursive: true });
// Versione corrente delle novità: la finestra «Novità» si chiude solo con il numero giusto.
const RELEASE = /version:\s*"([^"]+)"/.exec(readFileSync(path.join(__dirname, "../../frontend/src/config/release.ts"), "utf8"))![1];
const TITLES: [string, number, string][] = JSON.parse(process.env.VIDEO_TITLES || "null") || [
  ["movie", 438631, "Dune"],
  ["movie", 872585, "Oppenheimer"],
  ["movie", 693134, "Dune - Parte due"],
  ["movie", 157336, "Interstellar"],
  ["tv", 100088, "The Last of Us"],
  ["tv", 1396, "Breaking Bad"],
];

test.beforeEach(async ({ context }) => {
  await context.addInitScript((version) => {
    try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", version); } catch { /* */ }
  }, RELEASE);
});

async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: path.join(OUT, `${info.project.name}-${name}.png`) }).catch(() => {});
}

async function openVideos(page: Page, type: string, id: number) {
  await page.goto(`/browse/${type}/${id}`, { waitUntil: "domcontentloaded" });
  await page.locator("h1").first().waitFor({ timeout: 60_000 });
  const section = page.getByTestId("detail-videos");
  // Nessun video ufficiale: la sezione non compare (comportamento voluto).
  if (!(await section.waitFor({ timeout: 40_000 }).then(() => true).catch(() => false))) return null;
  await section.scrollIntoViewIfNeeded();
  // La playlist arriva dal backend (prima volta: qualche secondo).
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="dc-qitem"], [data-testid="dc-play"], [data-testid="dc-link"]').length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return section;
}

async function waitPlaying(page: Page, timeout = 30_000) {
  const t0 = Date.now();
  const ok = await page.waitForFunction(() => {
    const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]');
    return !!v && v.currentTime > 0.5 && !v.paused;
  }, null, { timeout }).then(() => true).catch(() => false);
  return { ok, ms: Date.now() - t0 };
}

const videoState = (page: Page) => page.evaluate(() => {
  const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]');
  return v ? { w: v.videoWidth, h: v.videoHeight, t: Number(v.currentTime.toFixed(1)), paused: v.paused, muted: v.muted, volume: v.volume, duration: v.duration, controls: v.controls } : null;
});

test("player con playlist", async ({ context }, info) => {
  // Una pagina nuova per ogni titolo: se il motore del browser si blocca su un video, gli altri titoli
  // si provano comunque (su WebKit per Linux succede dopo qualche video).
  let page = await context.newPage();
  test.setTimeout(900_000);
  const report: any = { project: info.project.name, viewport: page.viewportSize(), titles: [] };
  const save = () => writeFileSync(path.join(OUT, `${info.project.name}.json`), JSON.stringify(report, null, 1));
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 200)));

  for (const [type, id, name] of TITLES) {
    await page.close().catch(() => {});
    page = await context.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 200)));
    const row: any = { type, id, name };
    report.titles.push(row);
    try {
      const t0 = Date.now();
      row.viewport = page.viewportSize();
      if (!(await openVideos(page, type, id))) {
        row.noVideosSection = true;
        row.pageUsable = await page.locator("h1").first().isVisible();
        await shot(page, info, `${id}-senza-video`);
        save();
        continue;
      }
      row.playlistMs = Date.now() - t0;
      row.items = await page.getByTestId("dc-qitem").count() || (await page.getByTestId("dc-play").count());
      row.links = await page.getByTestId("dc-link").count();
      row.linkHosts = await page.getByTestId("dc-link").evaluateAll((as) => Array.from(new Set(as.map((a) => new URL((a as HTMLAnchorElement).href).hostname))));
      row.iframes = await page.locator('[data-testid="detail-videos"] iframe').count();
      row.streamRequestsBeforePlay = await page.evaluate(() => performance.getEntriesByType("resource").filter((e) => /\.m3u8|\/hls\//.test(e.name)).length);
      await shot(page, info, `${id}-playlist`);
      if (!(await page.getByTestId("dc-play").count())) { save(); continue; }

      row.embedItems = await page.locator('[data-testid="dc-qitem"]:has-text("YouTube"), [data-testid="dc-qitem"]:has-text("Vimeo")').count();
      row.ytRequestsBeforePlay = await page.evaluate(() => performance.getEntriesByType("resource").filter((e) => /youtube|ytimg|vimeo/.test(e.name)).map((e) => e.name.slice(0, 90)));
      const clickAt = Date.now();
      await page.getByTestId("dc-play").click({ timeout: 20_000 });
      // Primo video solo su YouTube/Vimeo: lettore ufficiale della piattaforma.
      if (await page.waitForFunction(() => !!document.querySelector('[data-testid="dc-embed"], [data-testid="dc-video"]'), null, { timeout: 5000 }).then(() => page.getByTestId("dc-embed").count()).catch(() => 0)) {
        row.embed = await page.getByTestId("dc-embed").locator("iframe").evaluate((f) => ({ host: new URL((f as HTMLIFrameElement).src).hostname, title: f.getAttribute("title") }));
        await page.waitForTimeout(4000);
        await shot(page, info, `${id}-incorporato`);
        save();
        continue;
      }
      const play = await waitPlaying(page);
      row.timeToPlayingMs = Date.now() - clickAt;
      row.playing = play.ok;
      row.afterStart = await videoState(page);
      row.qualityOptions = (await page.getByTestId("dc-quality").count()) ? await page.getByTestId("dc-quality").locator("option").allTextContents() : [];
      row.qualityAuto = (await page.getByTestId("dc-quality-auto").count()) ? await page.getByTestId("dc-quality-auto").textContent() : null;
      row.levels = await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')?.dataset.levels || "");
      row.subtitleOptions = (await page.getByTestId("dc-subtitles").count()) ? await page.getByTestId("dc-subtitles").locator("option").allTextContents() : [];
      await shot(page, info, `${id}-in-riproduzione`);

      // Qualità manuale: la più alta, poi di nuovo automatica.
      if (row.qualityOptions.length > 2) {
        const values = await page.getByTestId("dc-quality").locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
        await page.getByTestId("dc-quality").selectOption(values[1]);
        await page.waitForFunction((w) => (document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')?.videoWidth || 0) > w, row.afterStart?.w || 0, { timeout: 30_000 }).catch(() => {});
        row.manualTop = { label: row.qualityOptions[1], value: values[1], ...(await page.evaluate(() => { const d = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')?.dataset || ({} as any); return { level: d.level, requested: d.requested, lastError: d.lastError, errors: (d.errors || '').slice(-300), hlsLevels: d.hlsLevels }; })), ...(await videoState(page)) };
        await page.getByTestId("dc-quality").selectOption(values[values.length - 1]);
        await page.waitForFunction((w) => (document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')?.videoWidth || 9999) < w, row.afterStart?.w || 9999, { timeout: 30_000 }).catch(() => {});
        row.manualLow = { label: row.qualityOptions[row.qualityOptions.length - 1], ...(await videoState(page)) };
        await page.getByTestId("dc-quality").selectOption("-1");
      }
      // Sottotitoli, se ci sono.
      if (row.subtitleOptions.length > 1) {
        const values = await page.getByTestId("dc-subtitles").locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
        await page.getByTestId("dc-subtitles").selectOption(values[1]);
        await page.waitForTimeout(4000);
        row.subtitleShowing = await page.evaluate(() => Array.from(document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')!.textTracks).some((t) => t.mode === "showing"));
      }
      // Controlli: pausa, ripresa, volume, avanzamento, schermo intero.
      row.controls = await page.evaluate(async () => {
        const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]')!;
        const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
        v.pause(); await wait(300); const paused = v.paused;
        await Promise.race([v.play().catch(() => {}), wait(3000)]); await wait(800); const resumed = !v.paused;
        v.volume = 0.4; const volume = Math.abs(v.volume - 0.4) < 0.01;
        const before = v.currentTime; v.currentTime = Math.min((v.duration || 90) - 4, before + 25); await wait(3000);
        const seek = v.currentTime > before + 10;
        let fullscreen = false;
        try {
          await Promise.race([v.requestFullscreen(), wait(3000).then(() => { throw new Error("timeout"); })]);
          await wait(400); fullscreen = document.fullscreenElement === v; await Promise.race([document.exitFullscreen(), wait(2000)]);
        } catch { fullscreen = !!(v as any).webkitSupportsFullscreen; }
        return { paused, resumed, volume, seek, fullscreen };
      });
      // Secondo video della playlist.
      if ((await page.getByTestId("dc-qitem").count()) > 1) {
        const at = Date.now();
        await page.getByTestId("dc-qitem").nth(1).click({ timeout: 20_000 });
        await page.waitForTimeout(300);
        if (await page.waitForFunction(() => !!document.querySelector('[data-testid="dc-embed"], [data-testid="dc-video"]'), null, { timeout: 5000 }).then(() => page.getByTestId("dc-embed").count()).catch(() => 0)) {
          row.secondItem = { embed: await page.getByTestId("dc-embed").locator("iframe").evaluate((f) => new URL((f as HTMLIFrameElement).src).hostname) };
        } else {
          const second = await waitPlaying(page);
          row.secondItem = { ok: second.ok, ms: Date.now() - at, state: await videoState(page) };
        }
      }
    } catch (e) {
      row.error = String(e).slice(0, 300);
      await shot(page, info, `${id}-errore-test`);
    }
    save();
  }

  // Errore di rete sul flusso: il player mostra il messaggio, la scheda resta usabile.
  {
    const [type, id] = TITLES[0];
    const ctx = page.context();
    await ctx.route(/\.m3u8|\/hls\//, (route) => route.abort("failed"));
    const row: any = { name: "errore simulato", type, id };
    try {
      await openVideos(page, type, id);
      if (await page.getByTestId("dc-play").count()) {
        const t0 = Date.now();
        await page.getByTestId("dc-play").click({ timeout: 20_000 });
        await page.getByTestId("dc-video-error").waitFor({ timeout: 45_000 });
        row.errorShown = true;
        row.msToError = Date.now() - t0;
        row.retryButton = await page.getByTestId("dc-retry").isVisible();
        row.nextButton = await page.getByTestId("dc-next").isVisible().catch(() => false);
        await page.getByTestId("dc-retry").click({ timeout: 20_000 });
        await page.waitForTimeout(3000);
        row.pageStillUsable = await page.locator("h1").first().isVisible();
        await shot(page, info, `${id}-errore-simulato`);
      } else row.skipped = "nessun video riproducibile";
    } catch (e) { row.error = String(e).slice(0, 300); }
    await ctx.unroute(/\.m3u8|\/hls\//);
    report.errorCase = row;
  }
  report.pageErrors = pageErrors;
  save();
  expect(report.titles.length).toBeGreaterThan(0);
});
