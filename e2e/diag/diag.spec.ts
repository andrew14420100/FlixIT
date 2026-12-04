import { test, chromium, devices } from "@playwright/test";
import { writeFileSync } from "node:fs";

// Diagnostica: cosa fa il trailer della home (eventi del <video>, chiamate play/pause, stato data-active).
test("diagnostica trailer home", async () => {
  test.setTimeout(240_000);
  const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  const out: any = {};
  for (const [label, base] of [["anteprima", "https://lavoro-video.flixit-a28.pages.dev"], ["anteprima-cdp", "https://lavoro-video.flixit-a28.pages.dev"]]) {
    const ctx = await browser.newContext({ ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => {
      try { localStorage.setItem("dg:welcome-seen-v3", "1"); } catch { /* */ }
      const log: any[] = ((window as any).__vlog = []);
      const t0 = performance.now();
      const push = (m: string) => log.push(Math.round(performance.now() - t0) + " " + m);
      const P = HTMLMediaElement.prototype;
      const play = P.play, pause = P.pause;
      P.play = function () { push("play() preload=" + this.preload + " src=" + String(this.currentSrc || this.src).slice(0, 40)); const r = play.call(this); r?.catch?.((e: any) => push("play rifiutato " + e?.name + " " + e?.message)); return r; };
      P.pause = function () { push("pause()"); return pause.call(this); };
      ["loadstart", "loadedmetadata", "canplay", "playing", "waiting", "stalled", "suspend", "error", "emptied", "ended"].forEach((ev) =>
        document.addEventListener(ev, (e: any) => { if (e.target?.tagName === "VIDEO") push("ev " + ev + " rs=" + e.target.readyState + " ns=" + e.target.networkState); }, true));
      const MS = (window as any).MediaSource;
      if (MS) { const add = MS.prototype.addSourceBuffer; MS.prototype.addSourceBuffer = function (t: string) { push("addSourceBuffer " + t); return add.call(this, t); }; }
      setInterval(() => { const p = document.querySelector('[data-testid="trailer-player"]'); if (p) push("active=" + p.getAttribute("data-active")); }, 2000);
    });
    const page = await ctx.newPage();
    if (label.endsWith("-cdp")) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("Network.enable");
      cdp.on("Network.loadingFinished", () => {});
    }
    const consoleLines: string[] = [];
    page.on("console", (m) => consoleLines.push(m.type() + ": " + m.text().slice(0, 200)));
    page.on("pageerror", (e) => consoleLines.push("pageerror: " + String(e.message).slice(0, 200)));
    const media: string[] = [];
    page.on("request", (r) => { if (/m3u8|itunes-assets|\.ts|\.mp4/.test(r.url())) media.push(r.url().slice(0, 110)); });
    await page.goto(base + "/", { waitUntil: "load" });
    for (let i = 0; i < 3; i++) {
      const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua|Entra)/i }).first();
      if (!(await btn.isVisible().catch(() => false))) break;
      await btn.click().catch(() => {}); await page.waitForTimeout(400);
    }
    await page.waitForTimeout(4000);
    await page.evaluate(() => { (window as any).__perfProbe = true; });
    await page.waitForTimeout(21_000);
    out[label] = {
      log: await page.evaluate(() => (window as any).__vlog),
      video: await page.evaluate(() => Array.from(document.querySelectorAll("video")).map((v) => ({ paused: v.paused, w: v.videoWidth, rs: v.readyState, ns: v.networkState, preload: v.preload, muted: v.muted, err: v.error?.message }))),
      console: consoleLines.slice(0, 40),
      media: media.slice(0, 25), mediaCount: media.length,
    };
    await ctx.close();
  }
  writeFileSync("diag-out.json", JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
});
