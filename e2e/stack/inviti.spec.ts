import { expect, test } from "@playwright/test";
import { returningVisitor } from "./helpers";

test.beforeEach(async ({ context }) => { await returningVisitor(context); });

const EMAIL = process.env.E2E_ADMIN2_EMAIL!;
const PASSWORD = process.env.E2E_ADMIN2_PASSWORD!;

async function adminToken(request) {
  const r = await request.post("/api/auth/login", { data: { email: EMAIL, password: PASSWORD } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).token;
}

test("invito di un utente: link monouso, password scelta, accesso", async ({ page, request }) => {
  const token = await adminToken(request);
  const email = `utente-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const created = await request.post("/api/admin/invites", { data: { email, name: "Giulia" }, headers: { Authorization: `Bearer ${token}` } });
  expect(created.ok()).toBeTruthy();
  const path = new URL((await created.json()).url).pathname;

  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Benvenuto, Giulia" })).toBeVisible();
  // Il pulsante resta spento finché le password non vanno bene.
  await page.getByTestId("invite-password").fill("corta");
  await expect(page.getByTestId("invite-submit")).toBeDisabled();
  await page.getByTestId("invite-password").fill("giulia-password-1");
  await page.getByTestId("invite-confirm").fill("giulia-password-1");
  await page.getByTestId("invite-submit").click();
  await expect(page.getByTestId("invite-done")).toBeVisible();
  await page.waitForURL((url) => url.pathname === "/");

  // Il link non vale una seconda volta.
  await page.evaluate(() => { localStorage.removeItem("user_token"); localStorage.removeItem("admin_token"); });
  await page.goto(path);
  await expect(page.getByTestId("invite-error")).toContainText("non è più valido");

  // Accesso con la password scelta; con quella sbagliata un messaggio chiaro.
  await page.goto("/accedi");
  await page.getByTestId("auth-page-email").fill(email);
  await page.getByTestId("auth-page-password").fill("sbagliata-123");
  await page.getByTestId("auth-page-submit").click();
  await expect(page.getByTestId("auth-page-alert")).toContainText("non corrette");
  await page.getByTestId("auth-page-password").fill("giulia-password-1");
  await page.getByTestId("auth-page-submit").click();
  await expect(page.getByTestId("auth-page-alert")).toContainText("bentornato");
});

test("troppi tentativi: l'accesso si ferma con un messaggio comprensibile", async ({ page }) => {
  const email = `tentativi-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto("/accedi");
  await page.getByTestId("auth-page-email").fill(email);
  for (let i = 0; i < 6; i++) {
    await page.getByTestId("auth-page-password").fill(`sbagliata-${i}`);
    await page.getByTestId("auth-page-submit").click();
    await expect(page.getByTestId("auth-page-alert")).toBeVisible();
  }
  await expect(page.getByTestId("auth-page-alert")).toContainText("Troppi tentativi");
});
