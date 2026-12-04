import { defineConfig, devices } from "@playwright/test";

// Verifiche prima della pubblicazione: compatibilità frontend/backend (stack separato), sessione lunga,
// qualità dei trailer. Google Chrome (canale "chrome") per i codec H.264/AAC dei trailer.
export default defineConfig({
  testDir: "./verifica",
  timeout: 60 * 60 * 1000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: { locale: "it-IT", timezoneId: "Europe/Rome", actionTimeout: 20_000, navigationTimeout: 60_000, launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } },
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
});
