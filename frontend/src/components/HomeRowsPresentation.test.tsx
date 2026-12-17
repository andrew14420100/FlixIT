// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "fs";
import path from "path";

jest.mock("@mui/material/useMediaQuery", () => () => false);
jest.mock("react-slick", () => () => null);
jest.mock("./slick-slider/CustomNavigation", () => () => null);
jest.mock("src/components/NetflixNavigationLink", () => () => null);
jest.mock("src/components/VideoItemWithHover", () => () => (
  <div data-testid="poster-card" />
));
let mockArtworkReady = () => true;
jest.mock("src/hooks/useArtworkBatch", () => () => ({
  isReady: (item) => mockArtworkReady(item),
  isFetching: false,
  error: null,
  data: {},
  refetch: jest.fn(),
}));

import HomepageSlider from "./HomepageSlider";
import Top10Row from "./Top10Row";

async function render(node) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  await act(async () => { root.render(node); });
  return {
    host,
    cleanup: async () => {
      await act(async () => { root.unmount(); });
      host.remove();
      globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
}

test("home: sezione con 1 titolo = solo fila poster, niente blocco in evidenza", async () => {
  const { host, cleanup } = await render(
    <HomepageSlider
      title="Netflix"
      items={[{ id: 1, type: "movie", title: "Titolo in evidenza", overview: "Descrizione lunga del titolo" }]}
      minItems={1}
    />
  );
  try {
    expect(host.querySelectorAll('[data-testid="poster-card"]')).toHaveLength(1);
    expect(host.querySelectorAll(".dg-sparse__item")).toHaveLength(1);
    expect(host.querySelector('[data-testid="sparse-editorial-card"]')).toBeNull();
    expect(host.textContent).toContain("Netflix");
    expect(host.textContent).not.toContain("Scopri di più");
    expect(host.textContent).not.toContain("Descrizione lunga del titolo");
  } finally {
    await cleanup();
  }
});

test("home: Top 10 rende numero dietro ogni poster", async () => {
  const items = [1, 2, 3].map((id) => ({ id, type: "movie", title: `Titolo ${id}` }));
  const { host, cleanup } = await render(<Top10Row title="Top 10 in Italia oggi" items={items} />);
  try {
    expect([...host.querySelectorAll(".t10__num")].map((el) => el.textContent)).toEqual(["1", "2", "3"]);
    expect(host.querySelectorAll(".t10__poster [data-testid='poster-card']")).toHaveLength(3);
  } finally {
    await cleanup();
  }
});

test("home: Top 10 sempre 10 card e numeri 1-10 anche se manca la locandina del n.2", async () => {
  // 12 candidati (10 + riserve), duplicato e titolo in accesso anticipato:
  // il n.2 senza poster viene sostituito dall'11°, niente 9 card né buco.
  mockArtworkReady = (item) => item.id !== 2;
  const items = [
    ...Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, type: "movie", title: `Titolo ${i + 1}`,
      ...(i === 0 ? { early_until: "2026-12-17T09:00:00Z" } : {}),
    })),
    { id: 1, type: "movie", title: "Duplicato" },
  ];
  const { host, cleanup } = await render(<Top10Row title="Top 10 in Italia oggi" items={items} />);
  try {
    expect([...host.querySelectorAll(".t10__num")].map((el) => el.textContent))
      .toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(host.querySelectorAll(".t10__poster [data-testid='poster-card']")).toHaveLength(10);
  } finally {
    mockArtworkReady = () => true;
    await cleanup();
  }
});

test("home: CSS senza editoriale, poster Top 10 come le altre file e numero al 47% della card", () => {
  const sparse = fs.readFileSync(path.join(__dirname, "homepage-slider-sparse.css"), "utf8");
  const top10 = fs.readFileSync(path.join(__dirname, "top10-row.css"), "utf8");
  expect(sparse).not.toContain("dg-editorial");
  // Desktop: stesse card visibili della fila standard (5,25 / 6,3 / 7,3).
  expect(top10).toContain("--t10-poster: calc((96vw + 3.5px) / 5.25 - 7px)");
  expect(top10).toContain("--t10-poster: calc((96vw + 3.5px) / 6.3 - 7px)");
  expect(top10).toContain("--t10-poster: calc((96vw + 3.5px) / 7.3 - 7px)");
  // Telefono: stessa larghezza di .dgr__item (42vw, min 148px, max 212px).
  expect(top10).toContain("--t10-poster: clamp(148px, var(--dgm-card, 42vw), 212px)");
  // Numero davvero piccolo: item 1,5×poster (2:3), glifo
  // font×0,716 (cap-height Arial) + contorno ≈ 47% dell'altezza
  // card (fascia richiesta 45–50%), allineato in basso.
  expect(top10).toMatch(/\.t10__item \{[^}]*align-items: flex-end;[^}]*height: calc\(var\(--t10-poster\) \* 1\.5\)/s);
  const numRule = top10.match(/html body \[data-testid="home-page"\] \.t10 \.t10__item \.t10__num,[\s\S]*?\{([^}]*)\}/)?.[1] || "";
  const factor = Number(numRule.match(/font-size: calc\(var\(--t10-poster\) \* ([\d.]+)\) !important/)?.[1]);
  const stroke = Number(numRule.match(/-webkit-text-stroke: calc\(var\(--t10-poster\) \* ([\d.]+)\)/)?.[1]);
  const ratio = (factor * 0.716 + stroke) / 1.5;
  expect(ratio).toBeGreaterThanOrEqual(0.45);
  expect(ratio).toBeLessThanOrEqual(0.50);
  // Cascade anti-override: misure con !important e selettore
  // rafforzato, così fogli globali successivi non lo ingrandiscono.
  expect(numRule).toContain("height: calc(var(--t10-poster) * .70) !important");
  expect(numRule).toContain("max-height: calc(var(--t10-poster) * .70) !important");
  expect(numRule).toContain("line-height: .716 !important");
  expect(numRule).toContain("transform: none !important");
  expect(top10).toContain("text-box: trim-both cap alphabetic");
  // Solo una piccola parte finale sotto il poster: il numero (anche
  // l'1) resta quasi tutto visibile a sinistra, non appiccicato.
  const overlap = Number(numRule.match(/margin-right: calc\(var\(--t10-poster\) \* -([\d.]+)\)/)?.[1]);
  expect(overlap).toBeLessThanOrEqual(0.07);
  expect(top10).toContain("padding: 14px var(--t10-gutter) 42px calc(var(--t10-gutter) + 10px)");
  expect(top10).toContain(".t10__poster { position: relative; z-index: 2; flex: none; width: var(--t10-poster) !important; }");
});

test("catalogo: titolo grande anche ad apertura diretta /archivio (cascade anti-MUI)", () => {
  const archive = fs.readFileSync(path.join(__dirname, "archive", "archive-page.css"), "utf8");
  const rule = archive.match(/html body \[data-testid="archive-page"\] \.dg-archive__head \.dg-archive__title \{([^}]*)\}/)?.[1] || "";
  // Selettore rafforzato + !important: gli stili Typography/MUI
  // iniettati dopo non devono rimpicciolirlo all'apertura diretta.
  expect(rule).toContain("font-size: clamp(40px, 5vw, 64px) !important");
  expect(rule).toContain("font-weight: 850 !important");
  expect(rule).toContain("line-height: 1.02 !important");
});
