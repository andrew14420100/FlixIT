// @ts-nocheck
// L'ambiente Jest del repo non risolve react-router/dom: la shell non
// viene montata, servono solo le sue costanti/funzioni pure.
jest.mock("react-router-dom", () => ({
  useNavigate: () => () => {},
  useLocation: () => ({ pathname: "/" }),
  useParams: () => ({}),
  Outlet: () => null,
  Link: () => null,
  NavLink: () => null,
}));
import { ADMIN_SECTIONS, ADMIN_TAB_CANDIDATES, adminRoleLabel } from "./AdminLayout";

const flat = ADMIN_SECTIONS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));
const byPath = Object.fromEntries(flat.map((item) => [item.path, item]));

describe("shell admin: disposizione ordinata, stile invariato", () => {
  it("gruppi logici: Home, Contenuti, Persone, Premium e pagamenti, Sistema", () => {
    expect(ADMIN_SECTIONS.map((group) => group.label)).toEqual([
      "Home", "Contenuti", "Persone", "Premium e pagamenti", "Sistema",
    ]);
    expect(flat.map((item) => item.path)).toEqual([
      "", "hero",
      "studio", "video-guarda", "richieste-titoli",
      "users", "team", "tickets", "telegram",
      "plans", "payments", "crypto",
      "logs", "security",
    ]);
    expect(new Set(flat.map((item) => item.path)).size).toBe(flat.length);
    for (const item of flat) {
      expect(item.text).toBeTruthy();
      expect(item.short).toBeTruthy();
      expect(item.hint).toBeTruthy();
      expect(item.icon).toBeTruthy();
    }
  });

  it("voci che non gestivano nulla tolte dal menu", () => {
    for (const removed of ["sections", "menu", "premium-pages"]) {
      expect(byPath[removed]).toBeUndefined();
    }
    const texts = flat.map((item) => item.text);
    expect(texts).not.toContain("Sezioni home");
    expect(texts).not.toContain("Menu del sito");
    expect(texts).not.toContain("Pagine speciali");
  });

  it("Pagamenti e Criptovalute sono voci vere nel gruppo soldi", () => {
    expect(byPath.payments.text).toBe("Pagamenti");
    expect(byPath.payments.group).toBe("Premium e pagamenti");
    expect(byPath.crypto.text).toBe("Criptovalute");
    expect(byPath.crypto.short).toBe("Crypto");
    expect(byPath.crypto.group).toBe("Premium e pagamenti");
    expect(byPath.crypto.accent).toBe("crypto");
    expect(byPath.crypto.icon).toBeTruthy();
  });

  it("ogni sezione riservata dichiara il suo permesso, Panoramica è libera", () => {
    expect(byPath[""].perm).toBeUndefined();
    expect(byPath.hero.perm).toBe("home_view");
    expect(byPath.studio.perm).toBe("catalog_view");
    expect(byPath["video-guarda"].perm).toBe("catalog_view");
    expect(byPath["richieste-titoli"].perm).toBe("title_requests_view");
    expect(byPath["richieste-titoli"].badge).toBe("titleRequestsPending");
    expect(byPath.users.perm).toBe("users_view");
    expect(byPath.team.perm).toBe("full_admin");
    expect(byPath.tickets.perm).toBe("tickets_view");
    expect(byPath.telegram.perm).toBe("telegram_view");
    expect(byPath.plans.perm).toBe("plans_view");
    // Vedere pagamenti/crypto: payments_view (salvataggio crypto resta
    // superadmin/admin completo lato backend).
    expect(byPath.payments.perm).toBe("payments_view");
    expect(byPath.crypto.perm).toBe("payments_view");
    expect(byPath.logs.perm).toBe("logs_view");
    expect(byPath.security.perm).toBe("security_view");
  });

  it("tab telefono: Panoramica, Hero, Richieste, Crypto (+ Altro), con riserve", () => {
    expect(ADMIN_TAB_CANDIDATES.slice(0, 4)).toEqual(["", "hero", "richieste-titoli", "crypto"]);
    // Se manca un permesso subentrano Premium/Utenti/Ticket.
    expect(ADMIN_TAB_CANDIDATES.slice(4)).toEqual(["plans", "users", "tickets"]);
    for (const path of ADMIN_TAB_CANDIDATES) expect(byPath[path]).toBeTruthy();
  });

  it("etichetta ruolo leggibile per testata e menu account", () => {
    expect(adminRoleLabel("superadmin", true)).toBe("Superadmin");
    expect(adminRoleLabel("admin", true)).toBe("Admin completo");
    expect(adminRoleLabel("redazione", false)).toBe("Redazione");
    expect(adminRoleLabel(null, false)).toBe("Admin");
  });
});
