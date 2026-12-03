import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";

// Versione corrente delle novità, letta dal sorgente del sito.
const RELEASE = /version:\s*"([^"]+)"/.exec(readFileSync(path.join(__dirname, "../../frontend/src/config/release.ts"), "utf8"))![1];

// Di norma si prova il sito come un visitatore che ha già chiuso benvenuto e novità
// (alla prima visita le finestre coprono la pagina: c'è un test apposito più sotto).
test.beforeEach(async ({ page }, info) => {
  if (info.titlePath.includes("Prima visita")) return;
  await page.addInitScript((version) => {
    try {
      localStorage.setItem("dg:welcome-seen-v3", "1");
      localStorage.setItem("flixit:release-seen", version);
    } catch {}
  }, RELEASE);
});

// Errori JavaScript non gestiti della pagina (non quelli di rete di servizi esterni).
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("main-header")).toBeVisible();
  await expect(page.locator('a[href^="/browse/movie/"], a[href^="/browse/tv/"]').first()).toBeVisible({ timeout: 30_000 });
}

async function shot(page: Page, info: TestInfo, name: string) {
  await info.attach(name, { body: await page.screenshot({ fullPage: false }), contentType: "image/png" });
}

// Nessun elemento deve uscire dallo schermo in orizzontale (scroll laterale indesiderato).
async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.scrollingElement && document.scrollingElement.scrollWidth > width + 1) out.push(`pagina larga ${document.scrollingElement.scrollWidth}px su ${width}px`);
    return out;
  });
}

test.describe("Home", () => {
  test("carica righe e schede senza errori", async ({ page }, info) => {
    const errors = trackErrors(page);
    await openHome(page);
    const cards = page.locator('a[href^="/browse/movie/"], a[href^="/browse/tv/"]');
    expect(await cards.count()).toBeGreaterThan(10);
    // La prima copertina visibile deve essere un'immagine caricata davvero.
    const firstImg = cards.first().locator("img").first();
    await expect(firstImg).toBeVisible();
    await expect.poll(() => firstImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    expect(await horizontalOverflow(page)).toEqual([]);
    await shot(page, info, "home");
    expect(errors).toEqual([]);
  });
});

test.describe("Prima visita", () => {
  test("il benvenuto si apre e si chiude, poi la pagina è utilizzabile", async ({ page }, info) => {
    await page.goto("/");
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await shot(page, info, "benvenuto");
    await page.keyboard.press("Escape");
    // Dopo il benvenuto può comparire la finestra delle novità: si chiude allo stesso modo.
    for (let i = 0; i < 2 && (await page.getByRole("dialog").count()); i++) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByTestId("search-open").first().click();
    await expect(page.getByTestId("search-input").first()).toBeFocused();
  });
});

test.describe("Navigazione", () => {
  test("scheda → dettaglio → indietro", async ({ page }, info) => {
    const errors = trackErrors(page);
    await openHome(page);
    const card = page.locator('a[href^="/browse/movie/"], a[href^="/browse/tv/"]').first();
    const href = await card.getAttribute("href");
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect(page).toHaveURL(new RegExp(href!.replace(/\//g, "\\/") + "$"));
    await expect(page.getByTestId("detail-page")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveTitle(/.+/);
    await shot(page, info, "dettaglio");
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('a[href^="/browse/movie/"], a[href^="/browse/tv/"]').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("menu delle sezioni porta alle pagine", async ({ page }) => {
    await openHome(page);
    const isPhone = (page.viewportSize()?.width || 1200) < 900;
    const nav = isPhone ? page.getByTestId("global-mobile-bottom-nav") : page.locator("nav.lh-nav").first();
    await expect(nav).toBeVisible();
    const links = nav.locator("a[href^='/']");
    const total = await links.count();
    expect(total).toBeGreaterThan(1);
    const target = links.nth(1);
    const href = await target.getAttribute("href");
    await target.click();
    await expect(page).toHaveURL(new RegExp(href!.replace(/\//g, "\\/") + "$"));
  });
});

test.describe("Dettaglio", () => {
  test("«Dove guardarlo» elenca le piattaforme e si chiude", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.goto("/browse/movie/438631");
    await expect(page.getByTestId("detail-page")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("detail-where-to-watch").click();
    const sheet = page.getByTestId("where-to-watch");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("where-to-watch-provider").first().or(sheet.getByTestId("where-to-watch-empty"))).toBeVisible();
    await shot(page, info, "dove-guardarlo");
    await page.getByTestId("where-to-watch-close").click();
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe("Ricerca", () => {
  test("mostra solo titoli usciti e apre la scheda", async ({ page, request }, info) => {
    await openHome(page);
    await page.getByTestId("search-open").first().click();
    const input = page.getByTestId("search-input").first();
    await input.fill("Dune");
    const results = page.locator('[data-testid^="search-result-"]');
    await expect(results.first()).toBeVisible({ timeout: 20_000 });
    await shot(page, info, "ricerca");

    // Controllo incrociato con il server: ogni risultato deve risultare disponibile in Italia.
    const ids = await results.evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-testid")!.replace("search-result-", ""))));
    const metas = await results.evaluateAll((els) => els.map((el) => el.textContent || ""));
    const items = ids.map((id, i) => ({ id, type: /Serie TV/.test(metas[i]) ? "tv" : "movie" }));
    const verdict = await (await request.post("/api/public/availability", { data: { items } })).json();
    const ok = new Set(verdict.available.map((x: any) => `${x.type}:${x.id}`));
    expect(items.filter((x) => !ok.has(`${x.type}:${x.id}`))).toEqual([]);

    await results.first().click();
    await expect(page).toHaveURL(/\/browse\/(movie|tv)\/\d+$/);
    await expect(page.getByTestId("detail-page")).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("Catalogo e piattaforme", () => {
  test("catalogo con filtri", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.goto("/archivio");
    await expect(page.getByTestId("archive-page")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('a[href^="/browse/"]').first()).toBeVisible({ timeout: 30_000 });
    const opener = page.getByTestId("archive-open-filters");
    if (await opener.isVisible()) await opener.click();
    await expect(page.getByTestId("archive-filters")).toBeVisible();
    expect(await horizontalOverflow(page)).toEqual([]);
    await shot(page, info, "catalogo-filtri");
    expect(errors).toEqual([]);
  });

  test("indice piattaforme → pagina Netflix", async ({ page }, info) => {
    await page.goto("/piattaforme");
    await expect(page.getByTestId("platforms-index")).toBeVisible({ timeout: 30_000 });
    await page.locator('a[href="/piattaforma/netflix"]').first().click();
    await expect(page).toHaveURL(/\/piattaforma\/netflix$/);
    await expect(page.getByTestId("platform-page")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('a[href^="/browse/"]').first()).toBeVisible({ timeout: 30_000 });
    await shot(page, info, "piattaforma-netflix");
  });
});

test.describe("Smart TV", () => {
  test.use({
    viewport: { width: 1920, height: 1080 },
    userAgent: "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36",
    hasTouch: false,
    isMobile: false,
  });

  test("si naviga con le frecce del telecomando e OK apre il titolo", async ({ page }) => {
    const errors = trackErrors(page);
    await openHome(page);
    expect(await page.evaluate(() => document.documentElement.classList.contains("is-tv"))).toBe(true);
    // Nessuna sfocatura in tempo reale sulla TV.
    expect(await page.evaluate(() => [...document.querySelectorAll("body *")].filter((el) => { const st = getComputedStyle(el) as any; return (st.backdropFilter ?? st.webkitBackdropFilter ?? "none") !== "none"; }).length)).toBe(0);
    // Dall'inizio della pagina, giù porta in fretta su una scheda; destra si muove lungo la riga.
    let onCard = false;
    for (let i = 0; i < 12 && !onCard; i++) {
      await page.keyboard.press("ArrowDown");
      onCard = await page.evaluate(() => /^\/browse\/(movie|tv)\//.test(document.activeElement?.getAttribute("href") || ""));
    }
    expect(onCard).toBe(true);
    const first = await page.evaluate(() => document.activeElement?.getAttribute("href"));
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(400);
    const second = await page.evaluate(() => document.activeElement?.getAttribute("href") ?? `nessun link: ${document.activeElement?.outerHTML.slice(0, 160)}`);
    expect(second).toMatch(/^\/browse\/(movie|tv)\//);
    expect(second).not.toBe(first);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/browse\/(movie|tv)\/\d+/);
    expect(errors).toEqual([]);
  });
});

test.describe("Privacy", () => {
  test("nessuna richiesta a Google Fonts o a servizi di profilazione, caratteri caricati dal sito", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (req) => {
      // Solo ciò che chiede il sito: un trailer YouTube incorporato carica i propri caratteri nel suo riquadro.
      if (req.frame() !== page.mainFrame()) return;
      const host = new URL(req.url()).hostname;
      if (/googleapis\.com|gstatic\.com|posthog\.com|google-analytics|googletagmanager|doubleclick|facebook\.net/.test(host)) external.push(host);
    });
    await openHome(page);
    await page.waitForLoadState("networkidle").catch(() => {});
    expect(external).toEqual([]);
    expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Inter"') && [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Inter" && f.status === "loaded"); })).toBe(true);
    expect(await page.evaluate(() => document.cookie)).toBe("");
  });

  test("informativa raggiungibile e indicizzabile", async ({ page }) => {
    const res = await page.goto("/privacy");
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId("privacy-page").getByRole("heading", { level: 1 })).toHaveText("Privacy e cookie");
    await expect(page).toHaveTitle(/Privacy e cookie/);
    expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBe(0);
  });
});

test.describe("SEO e codici HTTP", () => {
  test("dettaglio 200 con canonical; pagina inesistente 404 e noindex; sitemap e robots", async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "controllo lato server: basta una volta");
    const detail = await request.get("/browse/movie/438631");
    expect(detail.status()).toBe(200);
    const html = await detail.text();
    expect(html).toContain('rel="canonical" href="https://doveguardarlo.eu/browse/movie/438631"');
    expect(html).toContain("application/ld+json");

    const missing = await request.get("/pagina-che-non-esiste-e2e");
    expect(missing.status()).toBe(404);
    expect(await missing.text()).toContain("noindex");

    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).toContain("<urlset");
    expect((xml.match(/<loc>/g) || []).length).toBeGreaterThan(1000);
    expect(await (await request.get("/robots.txt")).text()).toContain("Sitemap: https://doveguardarlo.eu/sitemap.xml");
  });
});

test.describe("Accessibilità", () => {
  for (const path of ["/", "/browse/movie/438631", "/archivio"]) {
    test(`nessuna violazione grave o critica su ${path}`, async ({ page }, info) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const summary = result.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, sample: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
      await info.attach("axe.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
      console.log(`[axe] ${info.project.name} ${path}: ${JSON.stringify(summary)}`);
      expect(summary.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
    });
  }
});

test.describe("Prestazioni (misura)", () => {
  test("tempi di caricamento della home", async ({ page }, info) => {
    await page.goto("/", { waitUntil: "load" });
    const lcp = await page.evaluate(() => new Promise<number>((resolve) => {
      let last = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) last = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      setTimeout(() => resolve(Math.round(last)), 3000);
    })).catch(() => -1);
    const metrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      const js = res.filter((r) => r.initiatorType === "script" || r.name.endsWith(".js"));
      return {
        ttfb: Math.round(nav.responseStart),
        domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
        load: Math.round(nav.loadEventEnd),
        jsKB: Math.round(js.reduce((s, r) => s + (r.transferSize || 0), 0) / 1024),
        requests: res.length,
      };
    });
    const all = { project: info.project.name, lcp, ...metrics };
    console.log("[perf] " + JSON.stringify(all));
    await info.attach("perf.json", { body: JSON.stringify(all, null, 2), contentType: "application/json" });
    expect(metrics.ttfb).toBeGreaterThan(0);
  });
});
