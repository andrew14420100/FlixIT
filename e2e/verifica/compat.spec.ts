import { test, expect, request as pwRequest, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Compatibilità tra il frontend e il backend del ramo in un ambiente separato:
 * MongoDB + backend del ramo (uvicorn) + sito servito da `wrangler pages dev`, cioè con le stesse
 * Cloudflare Pages Functions della produzione (middleware SEO e proxy /api con la cache).
 * Niente produzione, niente credenziali reali.
 */
const OUT = path.join(__dirname, "..", "verifica-out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:8788";
const report: any = { base: BASE, api: [], cache: [], pages: [] };
const save = () => writeFileSync(path.join(OUT, `compat-${test.info().project.name}.json`), JSON.stringify(report, null, 1));

// Contratto: gli indirizzi che il frontend chiama e i campi che legge.
const CONTRACT: [string, string[]][] = [
  ["/api/public/home-bootstrap-fast", ["hero", "rows"]],
  ["/api/public/videos/movie/438631?wait=25", ["items", "links", "pending"]],
  ["/api/public/trailer/movie/438631", []],
  ["/api/public/platforms", []],
  ["/api/public/platforms/pages", []],
  ["/api/public/archive/options", []],
  ["/api/public/archive?page=1", []],
  ["/api/public/search?q=dune", []],
  ["/api/public/seo/movie/438631", []],
  ["/api/public/media-assets/movie/438631", []],
  ["/api/public/availability/movie/438631", []],
  ["/api/public/coming-streaming/released", []],
  ["/api/public/top10-italia", []],
  ["/api/public/tv/1396/seasons", []],
];

test("contratto API attraverso il proxy di Cloudflare", async () => {
  test.setTimeout(300_000);
  const api = await pwRequest.newContext({ baseURL: BASE });
  for (const [url, keys] of CONTRACT) {
    const t0 = Date.now();
    const res = await api.get(url, { timeout: 60_000 }).catch((e) => null);
    const row: any = { url, status: res?.status() ?? 0, ms: Date.now() - t0, edge: res?.headers()["x-dg-edge"] || null };
    try {
      const body = await res!.json();
      row.missing = keys.filter((k) => !(k in body));
      if (url.includes("/videos/")) row.videos = { items: body.items?.length, links: body.links?.length, embeddable: (body.links || []).filter((l: any) => l.embeddable).length, pending: body.pending };
    } catch { row.json = false; }
    report.api.push(row);
  }
  save();
  for (const row of report.api) {
    expect(row.status, row.url).toBe(200);
    expect(row.missing || [], row.url).toEqual([]);
  }
});

test("cache condivisa: copie, esclusioni e dati personali", async () => {
  test.setTimeout(120_000);
  const api = await pwRequest.newContext({ baseURL: BASE });
  const edge = async (url: string, headers: Record<string, string> = {}) => (await api.get(url, { headers })).headers()["x-dg-edge"] || "nessuna";
  const rows: any[] = [];
  const url = "/api/public/platforms/pages";
  rows.push({ caso: "prima richiesta", stato: await edge(url) });
  rows.push({ caso: "seconda richiesta", stato: await edge(url) });
  rows.push({ caso: "con account (Authorization)", stato: await edge(url, { authorization: "Bearer prova" }) });
  rows.push({ caso: "con cookie", stato: await edge(url, { cookie: "s=1" }) });
  rows.push({ caso: "parametro personale", stato: await edge("/api/public/search?q=dune&user_id=user_abcd") });
  rows.push({ caso: "lista personale (/api/user)", stato: await edge("/api/user/list/user_abcd1234") });
  rows.push({ caso: "visita (POST)", stato: (await api.post("/api/public/visit", { data: { path: "/" } })).headers()["x-dg-edge"] || "nessuna" });
  report.cache = rows;
  save();
  expect(rows[1].stato).toBe("HIT");
  for (const r of rows.slice(2)) expect(r.stato, r.caso).toBe("nessuna");
});

async function dismiss(page: Page) {
  for (let i = 0; i < 3; i++) {
    const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua)/i }).first();
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

async function visit(page: Page, url: string, check?: (p: Page) => Promise<any>) {
  const errors: string[] = [];
  const failed: string[] = [];
  const onConsole = (m: any) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); };
  const onPageError = (e: Error) => errors.push("pageerror: " + String(e.message).slice(0, 200));
  const onResponse = (r: any) => { const u = new URL(r.url()); if (u.origin === new URL(BASE).origin && r.status() >= 400) failed.push(r.status() + " " + u.pathname + u.search); };
  page.on("console", onConsole); page.on("pageerror", onPageError); page.on("response", onResponse);
  const row: any = { url };
  try {
    const res = await page.goto(BASE + url, { waitUntil: "load", timeout: 60_000 });
    row.status = res?.status();
    await page.waitForTimeout(1500);
    await dismiss(page);
    await page.waitForTimeout(6000);
    row.title = await page.title();
    if (check) row.check = await check(page).catch((e) => ({ error: String(e).slice(0, 200) }));
  } catch (e) { row.error = String(e).slice(0, 200); }
  page.off("console", onConsole); page.off("pageerror", onPageError); page.off("response", onResponse);
  row.consoleErrors = errors; row.failed = failed;
  report.pages.push(row);
  save();
  return row;
}

test("pagine del sito con il backend nuovo", async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", "9.9.9"); } catch { /* */ } });
  await visit(page, "/", async (p) => ({ rows: await p.locator('[data-testid="home-rows"] > *').count(), hero: await p.locator('[data-testid="hero-section"], [data-testid="mobile-hero"]').count() }));
  await visit(page, "/browse/movie/438631", async (p) => {
    await p.getByTestId("detail-videos").scrollIntoViewIfNeeded();
    await p.waitForTimeout(3000);
    const items = await p.getByTestId("dc-qitem").count();
    await p.getByTestId("dc-play").click();
    const playing = await p.waitForFunction(() => { const v = document.querySelector<HTMLVideoElement>('[data-testid="dc-video"]'); return !!v && v.currentTime > 0.3; }, null, { timeout: 30_000 }).then(() => true).catch(() => false);
    return { items, playing };
  });
  await visit(page, "/browse/tv/100088", async (p) => ({ items: await p.getByTestId("dc-qitem").count(), links: await p.getByTestId("dc-link").count() }));
  await visit(page, "/browse/tv/1396");
  await visit(page, "/archivio", async (p) => ({ cards: await p.locator('a[href^="/browse/"]').count() }));
  await visit(page, "/piattaforme");
  await visit(page, "/piattaforma/netflix", async (p) => ({ cards: await p.locator('a[href^="/browse/"]').count() }));
  await visit(page, "/privacy");
  await visit(page, "/my-list");
  await visit(page, "/pagina-che-non-esiste", async (p) => ({ notFound: await p.getByTestId("error-page").count() }));
  const bad = report.pages.filter((r: any) => r.error || r.consoleErrors.some((e: string) => e.startsWith("pageerror")));
  expect(bad.map((r: any) => r.url)).toEqual([]);
});
