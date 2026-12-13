// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import CinematicEpisodes from "./CinematicEpisodes";

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { episodes: [{episode_number: 3, air_date:"2020-01-01"}, { episode_number: 9, air_date: "2020-01-01" }] } }),
}));

test("Guarda apre l'episodio scelto nella stagione selezionata", () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const play = jest.fn();
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    const seasons = [1, 2].map(season_number => ({ season_number, episode_count: 9 }));
    act(() => { root.render(<CinematicEpisodes mediaId={100} availableEpisodes={{1:[1,9],2:[9]}} detail={{seasons}} onPlayEpisode={play} />); });
    act(() => { host.querySelector(".dc-episode").click(); });
    expect(host.querySelectorAll(".dc-episode")).toHaveLength(1);
    expect(play).toHaveBeenLastCalledWith(1, 9);
    act(() => { host.querySelector(".season-glass").click(); });
    act(() => { document.querySelectorAll('[role="menuitem"]')[1].click(); });
    act(() => { host.querySelector(".dc-episode").click(); });
    expect(play).toHaveBeenLastCalledWith(2, 9);
  } finally {
    act(() => { root.unmount(); });
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
