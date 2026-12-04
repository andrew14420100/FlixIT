import { test, request as pwRequest } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Home durante un riavvio del backend (stack locale con le Pages Functions): il workflow ferma
 * uvicorn dopo la prova di compatibilità, che ha già salvato una risposta pubblica valida.
 * Si registrano lo stato della cache del proxy (`x-dg-edge`) e le righe che la home riesce a mostrare.
 */
const OUT = path.join(__dirname, "..", "verifica-out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:8788";

test("home con il backend fermo", async ({ page }) => {
  test.setTimeout(180_000);
  const report: any = { base: BASE };
  const api = await pwRequest.newContext({ baseURL: BASE });
  const t0 = Date.now();
  const res = await api.get("/api/public/home-bootstrap-fast", { timeout: 30_000 }).catch(() => null);
  report.api = res ? {
    status: res.status(), edge: res.headers()["x-dg-edge"] || null, ms: Date.now() - t0,
    rows: await res.json().then((d) => d?.rows?.length ?? 0).catch(() => null),
  } : { errore: "nessuna risposta" };
  await page.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", "9.9.9"); } catch { /* */ } });
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.waitForTimeout(15_000);
  report.pagina = {
    righe: await page.locator('[data-testid="home-rows"] > *').count(),
    copertina: await page.locator('[data-testid="hero-section"], [data-testid="mobile-hero"]').count(),
  };
  writeFileSync(path.join(OUT, `riavvio-${test.info().project.name}.json`), JSON.stringify(report, null, 1));
});
