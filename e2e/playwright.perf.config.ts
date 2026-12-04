import { defineConfig } from "@playwright/test";

// Confronto delle prestazioni tra produzione e anteprima (e2e/perf/perf.spec.ts). Un solo processo:
// i due siti si misurano a turno nello stesso browser, così le condizioni sono le stesse.
export default defineConfig({
  testDir: "./perf",
  timeout: 3 * 60 * 60 * 1000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
});
