// @ts-nocheck
import { activeNavIndex, isHeroRoute, mobileNavItems } from "./navActive";

const MENU = [
  { id: "home", path: "/" },
  { id: "film", path: "/film" },
  { id: "serie", path: "/serie-tv" },
  { id: "premium", path: "/premium" },
  { id: "catalogo", path: "/archivio" },
  { id: "richiedi", path: "/richiedi-un-titolo" },
];
const activeId = (pathname, menu = MENU) => menu[activeNavIndex(menu, pathname)]?.id ?? null;

describe("activeNavIndex", () => {
  it("route principali esatte e alias", () => {
    expect(activeId("/")).toBe("home");
    expect(activeId("/browse")).toBe("home");
    expect(activeId("/browse/latest")).toBe("home");
    expect(activeId("/film")).toBe("film");
    expect(activeId("/cinema")).toBe("film");
    expect(activeId("/serie-tv")).toBe("serie");
    expect(activeId("/serie")).toBe("serie");
    expect(activeId("/premium")).toBe("premium");
    expect(activeId("/archivio")).toBe("catalogo");
    expect(activeId("/archivio/")).toBe("catalogo");
    expect(activeId("/richiedi-un-titolo")).toBe("richiedi");
  });

  it("schede dettaglio e sottopagine appartengono alla loro sezione", () => {
    expect(activeId("/browse/movie/123")).toBe("film");
    expect(activeId("/browse/tv/456")).toBe("serie");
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
    const menu = [
      { id: "home", name: "Home", path: "/" },
      { id: "film", name: "Film", path: "/film" },
      { id: "serie", name: "Serie TV", path: "/serie-tv" },
      { id: "premium", name: "Premium", path: "/premium" },
      { id: "catalogo", name: "Catalogo", path: "/archivio" },
      { id: "richiedi", name: "Richiedi un titolo", path: "/richiedi-un-titolo" },
    ];
    const items = mobileNavItems(menu);
    expect(items.map((i) => i.id)).toEqual(["home", "film", "serie", "catalogo", "richiedi", "premium"]);
    expect(items.map((i) => i.shortLabel)).toEqual(["Home", "Film", "Serie", "Catalogo", "Richiedi", "Premium"]);
    // Etichetta intera conservata per aria-label/burger.
    expect(items[4].name).toBe("Richiedi un titolo");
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
