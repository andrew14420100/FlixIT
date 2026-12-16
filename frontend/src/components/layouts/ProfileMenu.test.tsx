// @ts-nocheck
import { profileMenuItems, profileRoleBadge } from "./ProfileMenu";

const ids = (user) => profileMenuItems(user).map((item) => item.id);
const byId = (user, id) => profileMenuItems(user).find((item) => item.id === id);

describe("dropdown profilo: poche voci, niente duplicati", () => {
  it("utente free: Premium in evidenza, poi Account/Lista/Impostazioni", () => {
    const user = { name: "Andrea", is_premium: false, is_admin: false, role: "user" };
    expect(ids(user)).toEqual(["premium", "account", "my-list", "settings"]);

    const premium = byId(user, "premium");
    expect(premium.label).toBe("Passa a Premium");
    expect(premium.to).toBe("/premium");
    expect(premium.primary).toBe(true);
    expect(premium.testId).toBe("menu-upgrade");
    expect(profileRoleBadge(user)).toBeNull();
  });

  it("utente Premium: una sola voce Premium con lo stato, niente banner doppione", () => {
    const user = {
      is_premium: true,
      is_admin: false,
      role: "user",
      premium: { expiresAt: "2027-01-15T00:00:00Z" },
    };
    expect(ids(user)).toEqual(["premium", "account", "my-list", "settings"]);
    expect(ids(user).filter((id) => id === "premium")).toHaveLength(1);

    const premium = byId(user, "premium");
    expect(premium.label).toBe("Premium");
    expect(premium.hint).toContain("Premium attivo fino al");
    expect(premium.to).toBe("/account?section=subscription");
    expect(premium.testId).toBe("profile-menu-premium-status");
  });

  it("admin e superadmin: niente voce Premium da comprare, badge ruolo e pannello", () => {
    const admin = { is_premium: false, is_admin: true, role: "admin" };
    expect(ids(admin)).toEqual(["account", "my-list", "settings", "admin"]);
    expect(byId(admin, "admin").admin).toBe(true);
    expect(profileRoleBadge(admin)).toBe("Admin");

    const superadmin = { is_premium: true, is_admin: true, role: "superadmin" };
    expect(ids(superadmin)).toEqual(["account", "my-list", "settings", "admin"]);
    expect(profileRoleBadge(superadmin)).toBe("Superadmin");
  });

  it("destinazioni reali dell'account e nessuna voce secondaria", () => {
    const user = { is_premium: false, is_admin: false, role: "user" };
    expect(byId(user, "account").to).toBe("/account");
    expect(byId(user, "my-list").to).toBe("/account?section=list");
    expect(byId(user, "settings").to).toBe("/account?section=settings");

    const labels = profileMenuItems(user).map((item) => item.label);
    for (const removed of [
      "Gestisci",
      "Abbonamento",
      "Continua a guardare",
      "Le mie piattaforme",
      "Guida al sito",
    ]) {
      expect(labels).not.toContain(removed);
    }
    // Ogni voce ha un'icona (set outline coerente) e una destinazione o azione.
    for (const item of profileMenuItems(user)) {
      expect(item.Icon).toBeTruthy();
      expect(item.to || item.admin).toBeTruthy();
    }
  });
});
