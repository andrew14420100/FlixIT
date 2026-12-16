// @ts-nocheck
import { formatAvailableAt, isEarlyAccessActive, planEntitlements } from "./premiumAccess";

const premium = (plan_name) => ({ role: "user", is_premium: true, premium: { plan_name } });

test("diritti per piano: download e accesso anticipato", () => {
  expect(planEntitlements(null).downloadAllowed).toBe(false);
  expect(planEntitlements(premium("Base · Mensile"))).toMatchObject({
    tier: "base", downloadAllowed: false, earlyAccess: false,
  });
  expect(planEntitlements(premium("Pro · Mensile"))).toMatchObject({
    tier: "pro", downloadAllowed: true, downloadMaxHeight: 1080,
    downloadMaxLabel: "1080p", earlyAccess: false,
  });
  expect(planEntitlements(premium("Unlimited · Mensile"))).toMatchObject({
    tier: "unlimited", downloadAllowed: true, downloadMaxHeight: 2160,
    downloadMaxLabel: "4K UHD", earlyAccess: true,
  });
});

test("admin uguale superadmin: nessuna restrizione", () => {
  for (const role of ["admin", "superadmin"]) {
    expect(planEntitlements({ role, is_premium: false })).toMatchObject({
      exempt: true, downloadAllowed: true, downloadMaxLabel: "4K UHD",
      earlyAccess: true,
    });
  }
});

test("gli entitlements del server vincono sulla riserva locale", () => {
  const user = {
    ...premium("Base · Mensile"),
    entitlements: {
      tier: "unlimited", plan_label: "Unlimited", exempt: false,
      download: { allowed: true, max_height: 2160, max_label: "4K UHD" },
      early_access: true,
    },
  };
  expect(planEntitlements(user).tier).toBe("unlimited");
  expect(planEntitlements(user).earlyAccess).toBe(true);
});

test("accesso anticipato attivo solo fino alla scadenza", () => {
  const now = Date.parse("2026-12-15T23:00:00+01:00");
  expect(isEarlyAccessActive("2026-12-16T22:00:00+01:00", now)).toBe(true);
  expect(isEarlyAccessActive("2026-12-15T22:00:00+01:00", now)).toBe(false);
  expect(isEarlyAccessActive(null, now)).toBe(false);
  const localNow = new Date(2026, 11, 15, 23, 0).getTime();
  const localUntil = new Date(2026, 11, 16, 21, 30).toISOString();
  expect(formatAvailableAt(localUntil, localNow)).toBe("domani alle 21:30");
});
