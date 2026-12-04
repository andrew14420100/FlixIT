import { test, chromium, devices } from "@playwright/test";

// Diagnostica: il thread principale risponde sul telefono? Tempi e stato a intervalli regolari.
test("diagnostica telefono", async () => {
  test.setTimeout(600_000);
  const browser = await chromium.launch({ channel: "chrome" });
  for (const [label, base] of [["anteprima", "https://lavoro-video.flixit-a28.pages.dev"], ["produzione", "https://doveguardarlo.eu"]]) {
    for (const url of ["/", "/archivio"]) {
      const ctx = await browser.newContext({ ...devices["Pixel 7"] });
      await ctx.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); } catch { /* */ } });
      const page = await ctx.newPage();
      const logs: string[] = [];
      page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text().slice(0, 140)); });
      page.on("pageerror", (e) => logs.push("pageerror: " + String(e.message).slice(0, 160)));
      const t0 = Date.now();
      await page.goto(base + url, { waitUntil: "commit", timeout: 60_000 }).catch((e) => logs.push("goto " + String(e).slice(0, 100)));
      console.log(label, url, "commit", Date.now() - t0);
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const state = await Promise.race([
          page.evaluate(() => ({
            ready: document.readyState,
            rows: document.querySelectorAll('[data-testid="home-rows"] > *').length,
            hero: document.querySelectorAll('[data-testid="mobile-hero"]').length,
            links: document.querySelectorAll('a[href^="/browse/"]').length,
            dialogs: document.querySelectorAll('[role="dialog"]').length,
            cls: document.documentElement.className.slice(0, 80),
          })),
          new Promise((r) => setTimeout(() => r("THREAD BLOCCATO (10 s)"), 10_000)),
        ]);
        console.log(label, url, Date.now() - t0, JSON.stringify(state));
      }
      console.log(label, url, "log", JSON.stringify(logs.slice(0, 8)));
      await ctx.close();
    }
  }
  await browser.close();
});
