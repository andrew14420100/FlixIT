import { defineConfig, devices } from "@playwright/test";

// Player con playlist sullo stack locale (vedi .github/workflows/anteprima-video.yml).
const TIZEN = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36";

export default defineConfig({
  testDir: "./video",
  timeout: 600_000,
  retries: 0,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL || "http://127.0.0.1:3000", locale: "it-IT", timezoneId: "Europe/Rome", actionTimeout: 20_000, navigationTimeout: 60_000 },
  projects: [
    // Google Chrome e non il Chromium di Playwright: solo Chrome ha i codec H.264/AAC dei trailer.
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } },
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
    { name: "tablet", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" } },
    { name: "tv", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1920, height: 1080 }, userAgent: TIZEN } },
    // WebKit su Linux: motore di Safari, ma senza il lettore HLS nativo di iOS (limite del test, non del sito).
    { name: "iphone", use: { ...devices["iPhone 14"] } },
  ],
});
