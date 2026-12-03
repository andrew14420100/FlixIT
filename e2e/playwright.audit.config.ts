import { defineConfig, devices } from "@playwright/test";

// Audit della produzione in sola lettura: misure, richieste, console, cache, immagini, accessibilità,
// movimento ridotto, flussi principali e video. Nessun accesso, nessun dato scritto sul sito
// (il conteggio delle visite ignora i browser automatici).
const baseURL = process.env.BASE_URL || "https://doveguardarlo.eu";
const TIZEN = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36";

export default defineConfig({
  testDir: "./audit",
  timeout: 1_200_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 3,
  reporter: [["list"]],
  use: { baseURL, locale: "it-IT", timezoneId: "Europe/Rome", screenshot: "off", trace: "off", actionTimeout: 20_000, navigationTimeout: 60_000 },
  projects: [
    // Google Chrome (canale "chrome"): a differenza del Chromium di Playwright ha i codec H.264/AAC dei trailer.
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } },
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
    { name: "iphone", use: { ...devices["iPhone 14"] } },
    { name: "tablet", use: { ...devices["iPad (gen 7) landscape"] } },
    { name: "tv", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1920, height: 1080 }, userAgent: TIZEN } },
  ],
});
