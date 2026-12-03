import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type BrowserContext, type Page } from "@playwright/test";

const RELEASE = /version:\s*"([^"]+)"/.exec(readFileSync(path.join(__dirname, "../../frontend/src/config/release.ts"), "utf8"))![1];

/** Visitatore che ha già chiuso benvenuto e novità (le finestre della prima visita coprono la pagina). */
export async function returningVisitor(context: BrowserContext) {
  await context.addInitScript((version) => {
    try {
      localStorage.setItem("dg:welcome-seen-v3", "1");
      localStorage.setItem("flixit:release-seen", version);
    } catch {}
  }, RELEASE);
}

// TOTP (RFC 6238) come l'app di autenticazione, per completare l'accesso nei test.
export function totp(secret: string, offset = 0): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = secret.replace(/\s+/g, "").toUpperCase();
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30) + offset));
  const digest = createHmac("sha1", bytes).update(counter).digest();
  const o = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export async function loginOnSite(page: Page, email: string, password: string, otp?: () => string) {
  await page.goto("/accedi");
  await page.getByTestId("auth-page-email").fill(email);
  await page.getByTestId("auth-page-password").fill(password);
  await page.getByTestId("auth-page-submit").click();
  if (otp) {
    await expect(page.getByTestId("auth-page-otp")).toBeVisible();
    await page.getByTestId("auth-page-otp").fill(otp());
    await page.getByTestId("auth-page-submit").click();
  }
  await expect(page.getByTestId("auth-page-alert")).toContainText("bentornato");
  await page.waitForURL((url) => !url.pathname.startsWith("/accedi"));
}

/** Dalla pagina Account apre il pannello admin (nuova scheda con il codice di sessione). */
export async function openAdmin(page: Page) {
  await page.goto("/account");
  const [admin] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("account-nav-admin").click()]);
  await admin.waitForLoadState();
  await expect(admin).toHaveURL(/\/admin\/[a-f0-9]{64}/);
  return admin;
}
