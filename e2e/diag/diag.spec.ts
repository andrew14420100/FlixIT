import { test, chromium, devices } from "@playwright/test";

// Diagnostica: telefono sull'anteprima e sulla produzione: file della home, schede del catalogo, errori.
test("diagnostica telefono", async () => {
  test.setTimeout(900_000);
  const browser = await chromium.launch({ channel: "chrome" });
  const out: any = {};
  for (const [label, base] of [["anteprima", "https://lavoro-video.flixit-a28.pages.dev"], ["produzione", "https://doveguardarlo.eu"]]) {
    const ctx = await browser.newContext({ ...devices["Pixel 7"] });
    await ctx.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); } catch { /* */ } });
    const page = await ctx.newPage();
    const logs: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text().slice(0, 160)); });
    page.on("pageerror", (e) => logs.push("pageerror: " + String(e.message).slice(0, 200)));
    const r: any = {};
    for (const url of ["/", "/archivio", "/piattaforma/netflix"]) {
      const t0 = Date.now();
      await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch((e) => logs.push("goto: " + String(e).slice(0, 120)));
      await page.waitForTimeout(2000);
      for (let i = 0; i < 3; i++) {
        const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua)/i }).first();
        if (!(await btn.isVisible().catch(() => false))) break;
        await btn.click().catch(() => {}); await page.waitForTimeout(400);
      }
      await page.waitForTimeout(5000);
      r[url] = await page.evaluate(() => ({
        rows: document.querySelectorAll('[data-testid="home-rows"] > *').length,
        hero: document.querySelectorAll('[data-testid="mobile-hero"], [data-testid="hero-section"]').length,
        links: document.querySelectorAll('a[href^="/browse/"]').length,
        cards: document.querySelectorAll('[data-testid^="video-card"], .netflix-standard-card-root, .dgr__item').length,
        bodyText: document.body.innerText.slice(0, 200),
        htmlClass: document.documentElement.className,
      }));
      r[url].ms = Date.now() - t0;
      console.log(label, url, JSON.stringify(r[url]));
    }
    out[label] = { pages: r, logs: logs.slice(0, 20) };
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
});
