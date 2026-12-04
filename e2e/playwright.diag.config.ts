import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: "./diag", timeout: 900_000, workers: 1, reporter: [["list"]] });
