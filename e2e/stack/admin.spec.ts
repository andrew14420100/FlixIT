import { expect, test } from "@playwright/test";
import { loginOnSite, openAdmin, returningVisitor, totp } from "./helpers";

const EMAIL = process.env.E2E_ADMIN_EMAIL!;
const PASSWORD = process.env.E2E_ADMIN_PASSWORD!;

test("superadmin: 2FA, ruoli, invito di un amministratore, permessi applicati", async ({ page, browser }) => {
  await returningVisitor(page.context());
  // 1. Accesso e attivazione della verifica in due passaggi dalla pagina Account.
  await loginOnSite(page, EMAIL, PASSWORD);
  await page.goto("/account?section=security");
  await page.getByTestId("security-mfa-start").click();
  await page.getByTestId("security-mfa-password").fill(PASSWORD);
  await page.getByTestId("security-panel").getByRole("button", { name: "Continua", exact: true }).click();
  const secret = (await page.getByTestId("security-mfa-secret").textContent())!.replace(/\s+/g, "");
  await page.getByTestId("security-mfa-code").fill(totp(secret));
  await page.getByTestId("security-mfa-confirm").click();
  await expect(page.getByTestId("security-recovery-codes")).toBeVisible();
  await page.getByTestId("security-codes-done").click();
  await expect(page.getByText("Verifica in due passaggi attiva")).toBeVisible();

  // 2. Uscita e nuovo accesso: ora serve il codice (quello del passo successivo, non riusato).
  await page.evaluate(() => localStorage.removeItem("user_token"));
  await loginOnSite(page, EMAIL, PASSWORD, () => totp(secret, 1));

  // 3. Pannello admin → Team → invito di un amministratore con ruolo «Redazione contenuti».
  // Una visita dal telefono (le visite di un browser automatico non vengono contate dal sito).
  const visit = await page.request.post("/api/public/visit", {
    data: { path: "/film", start: true, ref: "https://www.google.com/" },
    headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148 Safari/604.1" },
  });
  expect(visit.status()).toBe(204);
  const admin = await openAdmin(page);
  const visits = admin.getByTestId("visits-panel");
  await expect(visits).toBeVisible();
  await expect(visits.getByText("google.com")).toBeVisible();
  // Totale visite: selettore stabile nel nuovo admin, classi vecchie/nuove per la
  // compatibilità incrociata (frontend produzione e nuovo, backend produzione e nuovo).
  const visitsTotal = visits.locator('[data-testid="visits-total"], .axv__totals dd, .dg-visits__totals dd').first();
  await expect(visitsTotal).toBeVisible();
  await expect(visitsTotal).not.toHaveText("0");
  await admin.getByTestId("nav-team").click();
  await expect(admin.getByTestId("admin-team-page")).toBeVisible();
  await admin.getByTestId("team-invite-admin").click();
  const newEmail = `redazione-${Date.now()}@example.com`;
  await admin.getByLabel("Email").fill(newEmail);
  await admin.getByLabel("Ruolo").click();
  await admin.getByRole("option", { name: "Redazione contenuti" }).click();
  await admin.getByRole("button", { name: "Crea invito" }).click();
  const link = await admin.getByLabel("Link di invito").inputValue();
  expect(link).toMatch(/\/invito\/[\w-]{20,}$/);
  await admin.getByRole("button", { name: "Fatto" }).click();

  // 4. La persona invitata apre il link in un altro browser e sceglie la password.
  const other = await browser.newContext();
  await returningVisitor(other);
  const invited = await other.newPage();
  await invited.goto(new URL(link).pathname);
  await expect(invited.getByText("Sei stato invitato come amministratore")).toBeVisible();
  await invited.getByTestId("invite-password").fill("redazione-sicura-1");
  await invited.getByTestId("invite-confirm").fill("redazione-sicura-1");
  await invited.getByTestId("invite-submit").click();
  await expect(invited.getByTestId("invite-done")).toBeVisible();
  await invited.waitForURL(/\/account/);

  // 5. Il nuovo amministratore vede solo le sezioni del suo ruolo, e il server lo ferma comunque.
  const editorPanel = await openAdmin(invited);
  await expect(editorPanel.getByTestId("nav-hero")).toBeVisible();
  await expect(editorPanel.getByTestId("nav-users")).toHaveCount(0);
  await expect(editorPanel.getByTestId("nav-team")).toHaveCount(0);
  await editorPanel.goto(editorPanel.url().replace(/\/?$/, "/users"));
  await expect(editorPanel.getByText("Il tuo ruolo non comprende questa azione")).toBeVisible();

  // 6. Il registro di sicurezza del superadmin riporta l'invito e l'accettazione.
  await admin.getByTestId("nav-security").click();
  await expect(admin.getByTestId("admin-security-page")).toBeVisible();
  await expect(admin.getByRole("cell", { name: "Invito accettato" }).first()).toBeVisible();
  await expect(admin.getByRole("cell", { name: "2FA attivata" }).first()).toBeVisible();
  await other.close();
});
