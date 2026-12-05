import { expect, test } from "@playwright/test";
import { returningVisitor } from "./helpers";

// Player: un guasto temporaneo non deve apparire come «contenuto mancante», si deve poter
// riprovare senza uscire, e chiudendo il player non devono restare media o memoria trattenuta.
test.beforeEach(async ({ context }) => { await returningVisitor(context); });
// gc() esposto per misurare la memoria trattenuta dopo le chiusure del player (vale per tutto il file).
test.use({ launchOptions: { args: ["--js-flags=--expose-gc"] } });

const json = (status: number, body: unknown) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

test("server video irraggiungibile: messaggio temporaneo e «Riprova» senza uscire dal player", async ({ page }) => {
  let resolveCalls = 0;
  let healthy = false;
  await page.route("**/api/public/watch-video/**", (r) => r.fulfill(json(404, { found: false })));
  await page.route("**/api/public/torrent/**", (r) => r.fulfill(json(404, { detail: "Not Found" })));
  await page.route("**/api/local-video/resolve/**", (r) => {
    resolveCalls += 1;
    return r.fulfill(healthy ? json(404, { detail: "Video non presente" }) : json(503, { detail: "Server video non disponibile" }));
  });

  await page.goto("/watch/movie/603");
  await expect(page.getByTestId("stream-problem-title")).toHaveAttribute("data-kind", "server_unreachable");
  await expect(page.getByTestId("stream-problem-title")).toHaveText("Servizio momentaneamente non raggiungibile");
  const before = resolveCalls;
  healthy = true;
  await page.getByTestId("watch-retry").click();
  await expect.poll(() => resolveCalls).toBeGreaterThan(before);
  // Ora il servizio risponde: il titolo semplicemente non ha un video, e non si propone di riprovare.
  await expect(page.getByTestId("stream-problem-title")).toHaveAttribute("data-kind", "not_available");
  await expect(page.getByTestId("watch-retry")).toHaveCount(0);
  await expect(page).toHaveURL(/\/watch\/movie\/603/);
});

test("sessione scaduta: «Accesso richiesto» con il collegamento all'accesso", async ({ page }) => {
  await page.route("**/api/public/watch-video/**", (r) => r.fulfill(json(404, { found: false })));
  await page.route("**/api/local-video/resolve/**", (r) => r.fulfill(json(401, { detail: "Token non valido" })));
  await page.goto("/watch/movie/603");
  await expect(page.getByTestId("stream-problem-title")).toHaveAttribute("data-kind", "auth");
  await page.getByTestId("watch-login").click();
  await expect(page).toHaveURL(/\/accedi\?next=%2Fwatch%2Fmovie%2F603/);
});

test.describe("rilascio delle risorse", () => {
  test("aperture e chiusure ripetute del player non lasciano media attivi né memoria trattenuta", async ({ page }) => {
    await page.route("**/api/public/watch-video/movie/**", (r) => r.fulfill(json(200, { found: true, provider: "youtube", youtube_id: "eRsGyueVLvQ" })));
    await page.route(/youtube(-nocookie)?\.com/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html><body>video</body></html>" }));
    await page.goto("/privacy");
    const heap = async () => page.evaluate(() => { (window as any).gc?.(); return (performance as any).memory?.usedJSHeapSize || 0; });

    const open = async (i: number) => {
      await page.evaluate((p) => { window.history.pushState({}, "", p); window.dispatchEvent(new PopStateEvent("popstate")); }, `/watch/movie/${45745 + (i % 3)}`);
      await expect(page.getByTestId("watch-youtube")).toBeVisible();
      await page.goBack();
      await expect(page.getByTestId("watch-youtube")).toHaveCount(0);
      const active = await page.evaluate(() => ({
        iframes: document.querySelectorAll("iframe[src*='youtube']").length,
        playing: [...document.querySelectorAll("video,audio")].filter((m: any) => !m.paused).length,
      }));
      expect(active).toEqual({ iframes: 0, playing: 0 });
    };

    for (let i = 0; i < 3; i += 1) await open(i); // riscaldamento (moduli caricati una volta)
    const start = await heap();
    for (let i = 0; i < 15; i += 1) await open(i);
    const end = await heap();
    test.info().annotations.push({ type: "heap", description: `${(start / 1048576).toFixed(1)} → ${(end / 1048576).toFixed(1)} MiB` });
    if (start && end) expect(end - start).toBeLessThan(8 * 1024 * 1024);
  });
});
