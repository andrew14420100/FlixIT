// @ts-nocheck
/**
 * Regressione shell admin: niente overlay sul vecchio layout e selettori
 * sulle classi reali del DOM (Dg* dopo la rinomina MUI, stati Mui-*).
 */
import fs from "fs";
import path from "path";

const read = (relative) => fs.readFileSync(path.join(process.cwd(), relative), "utf8");

describe("admin stile home: foglio unico e classi reali", () => {
  const layout = read("src/admin/components/AdminLayout.tsx");
  const lazy = read("src/admin/lazyRoutes.tsx");
  const css = read("src/admin/components/admin-home.css");
  const notificationsCss = read("src/components/layouts/notifications.css");

  it("vecchi fogli non più importati, unico admin-home.css", () => {
    for (const source of [layout, lazy]) {
      expect(source).not.toMatch(/admin-v2\.css|admin-design\.css|dashboard-v2\.css|admin-shell\.css/);
      expect(source).toContain("admin-home.css");
    }
    expect(fs.existsSync(path.join(process.cwd(), "src/admin/components/admin-v2.css"))).toBe(false);
    expect(fs.existsSync(path.join(process.cwd(), "src/admin/components/admin-design.css"))).toBe(false);
    expect(fs.existsSync(path.join(process.cwd(), "src/admin/pages/dashboard-v2.css"))).toBe(false);
  });

  it("selettori duali Mui/Dg per i componenti chiave e stati Mui-*", () => {
    for (const pair of [
      ":is(.MuiPaper-root, .DgPaper-root)",
      ":is(.MuiButton-root, .DgBtn-root)",
      ":is(.MuiIconButton-root, .DgIconBtn-root)",
      ":is(.MuiOutlinedInput-root, .DgOutlinedInput-root)",
      ":is(.MuiMenu-paper, .DgMenu-paper)",
      ":is(.MuiMenuItem-root, .DgMenuItem-root)",
      ":is(.MuiDialog-paper, .DgDialog-paper)",
      ":is(.MuiPopover-paper, .DgPopover-paper)",
      ":is(.MuiTableCell-root, .DgTableCell-root)",
      ":is(.MuiChip-root, .DgChip-root)",
      ":is(.MuiTab-root, .DgTab-root)",
      ":is(.MuiSwitch-track, .DgSwitch-track)",
    ]) {
      expect(css).toContain(pair);
    }
    // Gli stati non vengono rinominati dal generatore di classi.
    expect(css).toContain(".Mui-selected");
    expect(css).toContain(".Mui-checked");
    expect(css).toContain(".Mui-focused");
    expect(css).toContain(".Mui-disabled");
    // Anche il centro notifiche aggancia il Paper reale DgPopover-paper.
    expect(notificationsCss).toContain(":is(.MuiPopover-paper, .DgPopover-paper).nb-paper");
  });

  it("dropdown animati e layout telefono presenti nella shell", () => {
    expect(layout).toContain("dg-admin-pop--sections");
    expect(layout).toContain("dg-admin-pop--account");
    expect(layout).toContain("dg-admin-tabs");
    expect(layout).toContain("dg-admin-sheet");
    expect(css).toContain("@keyframes dg-pop-in");
    expect(css).toContain("@keyframes dg-pop-out");
    expect(css).toContain("@media (max-width: 1023px)");
    expect(css).toContain("prefers-reduced-motion");
    // Testid storici della navigazione preservati.
    expect(layout).toContain("data-testid={`nav-${item.path || 'dashboard'}`}");
    expect(layout).toContain('data-testid="nav-badge-altro"');
    expect(layout).toContain("'admin-logo-phone'");
  });
});
