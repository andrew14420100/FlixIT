import { test, chromium, devices } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Qualità visiva dei trailer automatici: produzione (che forzava il livello più alto) e anteprima
 * (qualità adattata al riquadro) sullo stesso trailer, nello stesso fotogramma. Per ogni dispositivo:
 * livello scelto, pixel del video per pixel fisico del riquadro e una schermata del riquadro al
 * secondo 12, confrontata poi con SSIM (script Python nel workflow).
 */
const OUT = path.join(__dirname, "..", "verifica-out", "qualita");
mkdirSync(OUT, { recursive: true });
const TARGETS = String(process.env.TARGETS || "produzione=https://doveguardarlo.eu,anteprima=https://lavoro-video.flixit-a28.pages.dev")
  .split(",").map((p) => p.split("=")).map(([label, url]) => ({ label, url }));
const AT = 12;

const CASES = [
  { name: "home-desktop-1440", url: "/", options: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  { name: "home-tv-1920", url: "/", options: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } } },
  { name: "home-retina-1440x2", url: "/", options: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } },
  { name: "scheda-desktop-1440", url: "/browse/movie/438631", options: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  { name: "scheda-android", url: "/browse/movie/438631", options: { ...devices["Pixel 7"] } },
  { name: "scheda-tablet", url: "/browse/movie/438631", options: { ...devices["Desktop Chrome"], viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
];

test("qualità dei trailer automatici", async () => {
  test.setTimeout(40 * 60 * 1000);
  const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  const rows: any[] = [];
  for (const c of CASES) {
    for (const t of TARGETS) {
      const ctx = await browser.newContext({ ...c.options, locale: "it-IT" });
      await ctx.addInitScript(() => { try { localStorage.setItem("dg:welcome-seen-v3", "1"); localStorage.setItem("flixit:release-seen", "9.9.9"); } catch { /* */ } });
      const page = await ctx.newPage();
      const row: any = { case: c.name, target: t.label };
      try {
        await page.goto(t.url + c.url, { waitUntil: "load", timeout: 60_000 });
        for (let i = 0; i < 3; i++) {
          const btn = page.getByRole("button", { name: /^(Ho capito|Inizia|Chiudi|Continua)/i }).first();
          if (!(await btn.isVisible().catch(() => false))) break;
          await btn.click().catch(() => {}); await page.waitForTimeout(400);
        }
        const ok = await page.waitForFunction((at) => {
          const v = Array.from(document.querySelectorAll("video")).find((x) => !x.paused);
          return !!v && v.currentTime > at;
        }, AT, { timeout: 60_000 }).then(() => true).catch(() => false);
        row.playing = ok;
        if (ok) {
          // Fotogramma identico nei due siti: pausa e posizionamento esatto sul secondo AT.
          await page.evaluate(async (at) => {
            const v = Array.from(document.querySelectorAll("video")).find((x) => !x.paused)!;
            v.pause();
            v.currentTime = at;
            await new Promise((r) => v.addEventListener("seeked", r, { once: true }));
            await new Promise((r) => setTimeout(r, 1500));
          }, AT);
          // Il fotogramma decodificato, ritagliato «a copertura» come sullo schermo e portato ai pixel
          // fisici del riquadro: si confronta solo la qualità del video, senza testi e sfumature sopra.
          const frame = await page.evaluate(() => {
            const v = Array.from(document.querySelectorAll("video")).find((x) => x.readyState >= 2)!;
            const box = (v.closest('[data-testid="trailer-player"]') || v).getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            const W = Math.round(Math.min(box.width * dpr, 2400)), H = Math.round(W * box.height / box.width);
            const vw = v.videoWidth, vh = v.videoHeight;
            const scale = Math.max(box.width / vw, box.height / vh);
            const sw = box.width / scale, sh = box.height / scale;
            const canvas = document.createElement("canvas");
            canvas.width = W; canvas.height = H;
            const ctx = canvas.getContext("2d")!;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
            return {
              videoW: vw, videoH: vh, boxW: Math.round(box.width), boxH: Math.round(box.height), dpr,
              // Pixel di video per pixel fisico mostrato (1 = nitido; sotto 1 il video è ingrandito).
              ratio: Number((1 / (scale * dpr)).toFixed(2)),
              cap: v.dataset.cap || null, png: canvas.toDataURL("image/png"),
            };
          });
          row.shot = `${c.name}__${t.label}.png`;
          writeFileSync(path.join(OUT, row.shot), Buffer.from(frame.png.split(",")[1], "base64"));
          delete (frame as any).png;
          Object.assign(row, frame);
        }
        row.mediaBytes = await page.evaluate(() => performance.getEntriesByType("resource").filter((e: any) => /itunes-assets|\.ts|\.m4s|videoplayback/.test(e.name)).reduce((s, e: any) => s + (e.transferSize || e.encodedBodySize || 0), 0));
      } catch (e) { row.error = String(e).slice(0, 200); }
      rows.push(row);
      writeFileSync(path.join(OUT, "qualita.json"), JSON.stringify(rows, null, 1));
      await ctx.close();
    }
  }
  await browser.close();
});
