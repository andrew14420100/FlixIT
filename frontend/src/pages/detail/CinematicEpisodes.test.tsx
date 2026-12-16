// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import CinematicEpisodes from "./CinematicEpisodes";

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { episodes: [{episode_number: 3, air_date:"2020-01-01"}, { episode_number: 9, air_date: "2020-01-01" }] } }),
}));

function render(host, props) {
  const root = createRoot(host);
  act(() => { root.render(<CinematicEpisodes {...props} />); });
  return root;
}

test("Guarda apre l'episodio scelto nella stagione selezionata dal pannello", () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const play = jest.fn();
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const seasons = [1, 2].map(season_number => ({ season_number, episode_count: 9, air_date: "2020-01-01" }));
    root = render(host, { mediaId: 100, availableEpisodes: {1:[1,9],2:[9]}, detail: {seasons}, qualityHeight: 1440, onPlayEpisode: play });
    expect(host.querySelectorAll(".dce__episode")).toHaveLength(1);
    expect(host.textContent).toContain("2 episodi disponibili");
    expect(host.querySelector(".dce__quality").textContent).toBe("1440p");
    // Numero episodio grande a sinistra dell'immagine (ordine nel DOM per la griglia CSS).
    const episodeButton = host.querySelector(".dce__episode");
    expect(episodeButton.querySelector(".dce__num").textContent).toBe("9");
    expect(episodeButton.firstElementChild.classList.contains("dce__num")).toBe(true);
    expect(episodeButton.querySelector(".dce__num").compareDocumentPosition(episodeButton.querySelector(".dce__thumb")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const picker = host.querySelector('[data-testid="detail-season-picker"]');
    expect(picker.textContent).toContain("Stagione 1");
    expect(host.querySelector('[data-testid="detail-season-panel"]')).toBeNull();
    act(() => { host.querySelector(".dce__episode").click(); });
    expect(play).toHaveBeenLastCalledWith(1, 9);
    act(() => { picker.click(); });
    const options = host.querySelectorAll('[data-testid="detail-season-option"]');
    expect(options).toHaveLength(2);
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    act(() => { options[1].click(); });
    expect(host.querySelector('[data-testid="detail-season-panel"]')).toBeNull();
    expect(host.querySelector('[data-testid="detail-season-picker"]').textContent).toContain("Stagione 2");
    expect(host.textContent).toContain("1 episodio disponibile");
    act(() => { host.querySelector(".dce__episode").click(); });
    expect(play).toHaveBeenLastCalledWith(2, 9);
  } finally {
    if (root) act(() => { root.unmount(); });
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("Il pannello stagioni regge 25 stagioni e si chiude con Esc", () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const seasons = Array.from({ length: 25 }, (_, i) => ({ season_number: i + 1, episode_count: 10, air_date: "2001-01-01" }));
    const availableEpisodes = Object.fromEntries(seasons.map((s) => [s.season_number, [1, 2]]));
    root = render(host, { mediaId: 200, availableEpisodes, detail: { seasons }, onPlayEpisode: jest.fn() });
    act(() => { host.querySelector('[data-testid="detail-season-picker"]').click(); });
    const options = host.querySelectorAll('[data-testid="detail-season-option"]');
    expect(options).toHaveLength(25);
    // Ogni tessera della griglia resta leggibile: numero, titolo e conteggio episodi.
    expect(options[24].querySelector(".dce__season-num").textContent).toBe("25");
    expect(options[24].textContent).toContain("Stagione 25");
    expect(options[24].textContent).toContain("2 episodi");
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(host.querySelector('[data-testid="detail-season-panel"]')).toBeNull();
  } finally {
    if (root) act(() => { root.unmount(); });
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
