import { defineConfig, devices } from "@playwright/test";

// Stack completo avviato dalla CI: sito su :3000 (serve-build con API_PROXY) e backend su :8001.
export default defineConfig({
  testDir: "./stack",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1, // gli scenari condividono lo stesso database e lo stesso superadmin
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report-stack" }]],
  outputDir: "test-results-stack",
  use: { baseURL: process.env.BASE_URL || "http://127.0.0.1:3000", locale: "it-IT", timezoneId: "Europe/Rome", screenshot: "only-on-failure", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "android", use: { ...devices["Pixel 7"] }, testMatch: /inviti\.spec\.ts/ },
  ],
});
