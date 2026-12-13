// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import CinematicEpisodes from "./CinematicEpisodes";

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { episodes: [{episode_number: 3, air_date:"2020-01-01"}, { episode_number: 9, air_date: "2020-01-01" }] } }),
}));

test("Guarda apre l'episodio scelto nella stagione selezionata con le pillole", () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const play = jest.fn();
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    const seasons = [1, 2].map(season_number => ({ season_number, episode_count: 9 }));
    act(() => { root.render(<CinematicEpisodes mediaId={100} availableEpisodes={{1:[1,9],2:[9]}} detail={{seasons}} qualityHeight={1440} onPlayEpisode={play} />); });
    expect(host.querySelectorAll(".dce__episode")).toHaveLength(1);
    expect(host.textContent).toContain("2 episodi disponibili");
    expect(host.querySelector(".dce__quality").textContent).toBe("1440p");
    const pills = host.querySelectorAll('[data-testid="detail-season-pill"]');
    expect(pills).toHaveLength(2);
    expect(pills[0].getAttribute("aria-pressed")).toBe("true");
    act(() => { host.querySelector(".dce__episode").click(); });
    expect(play).toHaveBeenLastCalledWith(1, 9);
    act(() => { pills[1].click(); });
    expect(host.querySelectorAll('[data-testid="detail-season-pill"]')[1].getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("1 episodio disponibile");
    act(() => { host.querySelector(".dce__episode").click(); });
    expect(play).toHaveBeenLastCalledWith(2, 9);
  } finally {
    act(() => { root.unmount(); });
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
