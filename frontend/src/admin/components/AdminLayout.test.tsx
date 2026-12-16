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
import { ADMIN_SECTIONS, adminRoleLabel } from "./AdminLayout";

const flat = ADMIN_SECTIONS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));

describe("shell admin nuova: sezioni e permessi invariati", () => {
  it("tutte le sezioni principali restano, raggruppate e senza duplicati", () => {
    expect(ADMIN_SECTIONS.map((group) => group.label)).toEqual(["Sito", "Persone", "Contenuti e sistema"]);
    expect(flat.map((item) => item.path)).toEqual([
      "", "hero", "sections", "menu", "premium-pages",
      "users", "team", "tickets", "richieste-titoli", "telegram",
      "plans", "video-guarda", "studio", "logs", "security",
    ]);
    expect(new Set(flat.map((item) => item.path)).size).toBe(flat.length);
    for (const item of flat) {
      expect(item.text).toBeTruthy();
      expect(item.short).toBeTruthy();
      expect(item.hint).toBeTruthy();
      expect(item.icon).toBeTruthy();
    }
  });

  it("ogni sezione riservata dichiara il suo permesso, Panoramica è libera", () => {
    const byPath = Object.fromEntries(flat.map((item) => [item.path, item]));
    expect(byPath[""].perm).toBeUndefined();
    expect(byPath.hero.perm).toBe("home_view");
    expect(byPath.users.perm).toBe("users_view");
    expect(byPath.team.perm).toBe("full_admin");
    expect(byPath.tickets.perm).toBe("tickets_view");
    expect(byPath["richieste-titoli"].perm).toBe("title_requests_view");
    expect(byPath["richieste-titoli"].badge).toBe("titleRequestsPending");
    expect(byPath.plans.perm).toBe("plans_view");
    expect(byPath.studio.perm).toBe("catalog_view");
    expect(byPath.logs.perm).toBe("logs_view");
    expect(byPath.security.perm).toBe("security_view");
  });

  it("etichetta ruolo leggibile per testata e menu account", () => {
    expect(adminRoleLabel("superadmin", true)).toBe("Superadmin");
    expect(adminRoleLabel("admin", true)).toBe("Admin completo");
    expect(adminRoleLabel("redazione", false)).toBe("Redazione");
    expect(adminRoleLabel(null, false)).toBe("Admin");
  });
});
