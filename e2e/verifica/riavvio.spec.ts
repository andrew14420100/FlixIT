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
  if (res) {
    const body = await res.text().catch((e) => "ERRORE " + e?.message);
    let rows: any = null;
    try { rows = JSON.parse(body)?.rows?.length ?? 0; } catch { /* */ }
    const h = res.headers();
    report.api = {
      status: res.status(), edge: h["x-dg-edge"] || null, ms: Date.now() - t0, rows, bytes: body.length,
      type: h["content-type"] || null, encoding: h["content-encoding"] || null, length: h["content-length"] || null,
      inizio: body.slice(0, 160),
    };
  } else report.api = { errore: "nessuna risposta" };
  const calls: any[] = [];
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e?.message).slice(0, 200)));
  page.on("response", (r) => { if (r.url().includes("/api/")) calls.push({ url: r.url().replace(BASE, "").slice(0, 90), status: r.status(), edge: r.headers()["x-dg-edge"] || null }); });
  page.on("requestfailed", (r) => calls.push({ url: r.url().replace(BASE, "").slice(0, 90), failed: r.failure()?.errorText }));
  report.chiamate = calls;
  report.errori = errors;
  await page.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", "9.9.9"); } catch { /* */ } });
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.waitForTimeout(15_000);
  report.pagina = {
    righe: await page.locator('[data-testid="home-rows"] > *').count(),
    copertina: await page.locator('[data-testid="hero-section"], [data-testid="mobile-hero"]').count(),
  };
  writeFileSync(path.join(OUT, `riavvio-${test.info().project.name}.json`), JSON.stringify(report, null, 1));
});
