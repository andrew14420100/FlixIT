// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";

const mockUpdateHero = jest.fn(async () => ({ success: true }));
jest.mock("../services/api", () => ({
  adminAPI: {
    getContents: async () => ({
      items: [
        { tmdbId: 1, type: "movie" },
        { tmdbId: 2, type: "tv" },
      ],
    }),
    getHero: async () => ({ contentId: "1", mediaType: "movie", customTitle: "", customDescription: "", customBackdrop: "", seasonLabel: "" }),
    getHeroSuggestions: async () => null,
    updateHero: (...args) => mockUpdateHero(...args),
  },
}));
jest.mock("../services/tmdb", () => ({
  tmdbService: {
    getDetails: async (id, type) => ({
      id, title: id === 1 ? "Film Uno" : undefined, name: id === 2 ? "Serie Due" : undefined,
      overview: "Trama di prova", backdrop_path: "/backdrop.jpg", poster_path: "/poster.jpg",
      release_date: "2026-01-01", first_air_date: "2025-01-01", vote_average: 8.4,
    }),
    getImages: async () => ({ logos: [{ file_path: "/logo.png" }] }),
    search: async () => [],
    getImageUrl: (path) => `https://img.example${path}`,
    getBackdropUrl: (path) => `https://img.example${path}`,
    getLogoUrl: (path) => `https://img.example${path}`,
  },
}));

import HeroPage from "./HeroPage";

test("hero rifatta: anteprima, scelta da catalogo, modifiche non salvate, pubblicazione", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<HeroPage />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });

    // Anteprima grande del titolo in home ora, salvataggio già pubblicato.
    expect(host.querySelector('[data-testid="hero-preview"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="hero-dirty-chip"]').textContent).toContain("In home ora");
    expect(host.querySelector('[data-testid="hero-save-btn"]').disabled).toBe(true);
    expect(host.querySelector('[data-testid="hero-content-option-1"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="hero-custom-backdrop"]')).toBeTruthy();

    // Scelta di un altro titolo dal catalogo: diventa «non salvato».
    await act(async () => { host.querySelector('[data-testid="hero-content-option-2"]').click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(host.querySelector('[data-testid="hero-dirty-chip"]').textContent).toContain("Modifiche non salvate");
    expect(host.querySelector('[data-testid="hero-save-btn"]').disabled).toBe(false);
    expect(host.textContent).toContain("Serie Due");

    await act(async () => { host.querySelector('[data-testid="hero-save-btn"]').click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(mockUpdateHero).toHaveBeenCalledWith(expect.objectContaining({
      contentId: "2", mediaType: "tv",
      customTitle: null, customDescription: null, customBackdrop: null, seasonLabel: null,
    }));
    expect(host.querySelector('[data-testid="hero-dirty-chip"]').textContent).toContain("In home ora");
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
