// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "fs";
import path from "path";
import NetflixStandardCard from "./NetflixStandardCard";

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

const baseProps = {
  imageUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
  embeddedTitleTreatment: true,
  title: "Titolo di prova",
  href: "/browse/movie/1",
  portrait: true,
};

test("card in anteprima: badge breve Solo Unlimited, niente Appena aggiunto duplicato, qualità chiara", async () => {
  const now = Date.now();
  const { host, cleanup } = await render(
    <NetflixStandardCard
      {...baseProps}
      addedAt={new Date(now - 60 * 60 * 1000).toISOString()}
      earlyUntil={new Date(now + 60 * 60 * 1000).toISOString()}
      heightLabel={2160}
    />
  );
  try {
    const early = host.querySelector('[data-testid="early-access-badge"]');
    expect(early?.textContent).toBe("Solo Unlimited");
    expect(host.textContent).not.toContain("Novità subito, prime 24 ore solo per te");
    expect(host.querySelector('[data-testid="recently-added-badge"]')).toBeNull();
    // La copertina resta quella normale: nessun badge «Appena aggiunto»
    // cotto nell'immagine quando c'è l'anteprima.
    expect(host.querySelector("img")?.getAttribute("src"))
      .toBe("https://image.tmdb.org/t/p/w500/poster.jpg");
    const quality = host.querySelector('[data-testid="quality-badge"]');
    expect(quality?.textContent).toBe("4KUHD");
    expect(quality?.querySelector("b")?.textContent).toBe("4K");
    expect(quality?.querySelector("small")?.textContent).toBe("UHD");
  } finally {
    await cleanup();
  }
});

test("card: qualità reale, 1440p non diventa 4K UHD", async () => {
  const { host, cleanup } = await render(
    <NetflixStandardCard {...baseProps} heightLabel={1440} />
  );
  try {
    expect(host.querySelector('[data-testid="quality-badge"]')?.textContent).toBe("1440p");
    expect(host.querySelector('[data-testid="early-access-badge"]')).toBeNull();
  } finally {
    await cleanup();
  }
});

test("card: gerarchia CSS, qualità più grande della novità su desktop e telefono", () => {
  const coming = fs.readFileSync(path.join(__dirname, "coming.css"), "utf8");
  const recent = fs.readFileSync(path.join(__dirname, "recently-added-badge.css"), "utf8");
  // Ultime regole vincenti: qualità 26/23 px, novità e anteprima 19/18 px.
  expect(coming).toContain("height: 26px; padding: 0 10px");
  expect(coming).toContain("height: 23px; padding: 0 9px");
  expect(coming).toContain("height: 19px; min-height: 19px");
  expect(coming).toContain("height: 18px; min-height: 18px");
  expect(recent).toContain("height: 19px; padding: 0 8px");
  expect(recent).toContain("height: 18px; padding: 0 7px; font-size: 9.5px");
});
