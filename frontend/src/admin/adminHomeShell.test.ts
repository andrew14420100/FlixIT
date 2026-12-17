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

  it("portali admin vincono su flixit-ui.css globale (specificità 0,4,2 > 0,4,0)", () => {
    // flixit-ui.css: .DgPopover-paper:not(.lh-pop):not([class*="nb-"]):not([class*="rn-"])
    // con !important schiacciava dropdown/menu admin (vetro generico, niente glow).
    const flixitUi = read("src/components/flixit-ui.css");
    expect(flixitUi).toContain('.DgPopover-paper:not(.lh-pop):not([class*="nb-"])');
    for (const selector of [
      "html.dg-admin-html:root body :is(.MuiPopover-paper, .DgPopover-paper).dg-admin-pop",
      "html.dg-admin-html:root body :is(.MuiMenu-paper, .DgMenu-paper)",
      "html.dg-admin-html:root body :is(.MuiDialog-paper, .DgDialog-paper)",
    ]) {
      expect(css).toContain(selector);
    }
    // Le notifiche restano fuori dalla regola portali admin.
    expect(css).toContain(":not(.nb-paper)");
  });

  it("admin evidente: banda testata inline, glow, card con filo gradiente", () => {
    expect(layout).toContain('data-testid="admin-pagehead"');
    expect(layout).toContain("rgba(229,9,20,.34)");
    expect(css).toContain(".dg-admin.dg-admin .dg-admin-main :is(.MuiPaper-root, .DgPaper-root)");
    expect(css).toContain("linear-gradient(90deg, #ff3d4f, #e50914 55%, #a8127f) top / 100% 3px no-repeat");
    expect(css).toContain(".dg-admin.dg-admin .dg-dash-stat strong");
    expect(css).toContain(".dg-admin.dg-admin .dg-admin-tabs__bar");
  });

  it("centro notifiche evidente e a tutto schermo su telefono", () => {
    const bell = read("src/components/layouts/NotificationsBell.tsx");
    const header = read("src/components/layouts/MainHeader.tsx");
    // Campanella davvero usata in testata sito (desktop+telefono) e admin.
    expect(header).toContain("<NotificationsBell notifications={notifications} />");
    expect(layout).toContain("<NotificationsBell notifications={notifications} />");
    expect(bell).toContain('import "./notifications.css"');
    expect(bell).toContain('"-head-icon"');
    expect(notificationsCss).toContain(".nb-paper.nb-paper");
    expect(notificationsCss).toContain("height: 100dvh !important");
    expect(notificationsCss).toContain(".nb-paper .nb-item.is-unread");
    expect(notificationsCss).toContain("inset 4px 0 0 #e50914");
  });
});
