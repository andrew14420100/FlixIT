// @ts-nocheck
import { activeNavIndex, isHeroRoute, mobileNavItems } from "./navActive";

// Gerarchia menu attuale: Home, Catalogo, Richiedi, Premium (niente Film/Serie TV).
const MENU = [
  { id: "home", path: "/" },
  { id: "catalogo", path: "/archivio" },
  { id: "richiedi", path: "/richiedi-un-titolo" },
  { id: "premium", path: "/premium" },
];
const activeId = (pathname, menu = MENU) => menu[activeNavIndex(menu, pathname)]?.id ?? null;

describe("activeNavIndex", () => {
  it("route principali esatte e alias", () => {
    expect(activeId("/")).toBe("home");
    expect(activeId("/browse")).toBe("home");
    expect(activeId("/browse/latest")).toBe("home");
    // Pagine Film/Serie TV restano, ma la voce attiva è Catalogo.
    expect(activeId("/film")).toBe("catalogo");
    expect(activeId("/cinema")).toBe("catalogo");
    expect(activeId("/serie-tv")).toBe("catalogo");
    expect(activeId("/serie")).toBe("catalogo");
    expect(activeId("/browse/genre/movie")).toBe("catalogo");
    expect(activeId("/browse/genre/tv")).toBe("catalogo");
    expect(activeId("/premium")).toBe("premium");
    expect(activeId("/archivio")).toBe("catalogo");
    expect(activeId("/archivio/")).toBe("catalogo");
    expect(activeId("/richiedi-un-titolo")).toBe("richiedi");
  });

  it("schede dettaglio e sottopagine appartengono alla loro sezione", () => {
    expect(activeId("/browse/movie/123")).toBe("catalogo");
    expect(activeId("/browse/tv/456")).toBe("catalogo");
    expect(activeId("/premium/success")).toBe("premium");
    expect(activeId("/p/netflix")).toBe("premium");
    expect(activeId("/piattaforme")).toBe("catalogo");
    expect(activeId("/piattaforma/netflix")).toBe("catalogo");
    expect(activeId("/archivio-locale")).toBe("catalogo");
  });

  it("una voce Piattaforme propria vince sull'alias di Catalogo", () => {
    const menu = [...MENU, { id: "piattaforme", path: "/piattaforme" }];
    expect(activeId("/piattaforme", menu)).toBe("piattaforme");
    expect(activeId("/piattaforma/netflix", menu)).toBe("piattaforme");
  });

  it("route fuori menu: nessuna voce attiva, mai due", () => {
    expect(activeId("/account")).toBeNull();
    expect(activeId("/privacy")).toBeNull();
    expect(activeId("/termini")).toBeNull();
    expect(activeId("/premium/paypal-return")).toBe("premium");
    expect(activeId("/premium/cancel")).toBe("premium");
    expect(activeId("/my-list")).toBeNull();
    expect(activeId("/archivioo")).toBeNull();
    const duplicated = [...MENU, { id: "home-bis", path: "/" }];
    expect(activeNavIndex(duplicated, "/")).toBe(0);
  });
});

describe("isHeroRoute", () => {
  it("trasparente solo sulle pagine con hero", () => {
    expect(isHeroRoute("/")).toBe(true);
    expect(isHeroRoute("/browse/movie/123")).toBe(true);
    expect(isHeroRoute("/premium")).toBe(true);
    expect(isHeroRoute("/archivio")).toBe(false);
    expect(isHeroRoute("/piattaforme")).toBe(false);
    expect(isHeroRoute("/privacy")).toBe(false);
    expect(isHeroRoute("/account")).toBe(false);
  });
});

describe("mobileNavItems", () => {
  it("Richiedi tra le voci principali, Premium ultimo, etichette corte", () => {
    // Anche da un menu API/cache vecchio: Film e Serie TV vengono filtrate,
    // restano Home, Catalogo, Richiedi (visibile senza scorrere), Premium.
    const menu = [
      { id: "home", name: "Home", path: "/" },
      { id: "film", name: "Film", path: "/film" },
      { id: "serie", name: "Serie TV", path: "/serie-tv" },
      { id: "premium", name: "Premium", path: "/premium" },
      { id: "catalogo", name: "Catalogo", path: "/archivio" },
      { id: "richiedi", name: "Richiedi un titolo", path: "/richiedi-un-titolo" },
    ];
    const items = mobileNavItems(menu);
    expect(items.map((i) => i.id)).toEqual(["home", "catalogo", "richiedi", "premium"]);
    expect(items.map((i) => i.shortLabel)).toEqual(["Home", "Catalogo", "Richiedi", "Premium"]);
    // Etichetta intera conservata per aria-label/burger.
    expect(items[2].name).toBe("Richiedi un titolo");
  });

  it("voci extra dopo le principali, nascoste escluse", () => {
    const items = mobileNavItems([
      { id: "extra", name: "Extra", path: "/extra" },
      { id: "richiedi", name: "Richiedi un titolo", path: "/richiedi-un-titolo" },
      { id: "home", name: "Home", path: "/" },
      { id: "off", name: "Off", path: "/off", visible: false },
    ]);
    expect(items.map((i) => i.id)).toEqual(["home", "richiedi", "extra"]);
    expect(mobileNavItems(null)).toEqual([]);
  });
});

describe("menu senza Film/Serie TV in ogni superficie", () => {
  const fs = require("fs");
  const path = require("path");
  const read = (...parts) => fs.readFileSync(path.join(__dirname, ...parts), "utf8");

  it("header: voci di base e filtro lato client per API/cache vecchia", () => {
    const header = read("MainHeader.tsx");
    expect(header).not.toContain('{ id: "film", name: "Film"');
    expect(header).not.toContain('{ id: "serie", name: "Serie TV"');
    expect(header).toContain('path === "/film" || path === "/cinema" || path === "/serie" || path === "/serie-tv"');
    expect(header).toContain('const NAV_ORDER = ["/", "/archivio", "/richiedi-un-titolo", "/premium"];');
  });

  it("footer e barra in basso: stessa gerarchia, niente Film/Serie", () => {
    const footer = read("Footer.tsx");
    expect(footer).not.toContain('{ label: "Film", to: "/film" }');
    expect(footer).not.toContain('{ label: "Serie TV", to: "/serie-tv" }');
    const bottom = read("..", "mobile", "MobileGlobalBottomNav.tsx");
    expect(bottom).not.toContain('path === "/film"');
    expect(bottom).not.toContain('path === "/serie-tv"');
  });
});
