// @ts-nocheck
import { firstAvailableEpisode, hasEpisode } from "./firstEpisode";

describe("firstAvailableEpisode", () => {
  it("parte dal primo episodio della stagione più bassa disponibile", () => {
    expect(firstAvailableEpisode({ "2": [17, 9, 15] })).toEqual({ season: 2, episode: 9 });
    expect(firstAvailableEpisode({ "3": [1], "2": [4, 2] })).toEqual({ season: 2, episode: 2 });
    expect(firstAvailableEpisode({ "1": [1, 2], "2": [1] })).toEqual({ season: 1, episode: 1 });
  });

  it("restituisce null senza episodi validi", () => {
    expect(firstAvailableEpisode(null)).toBeNull();
    expect(firstAvailableEpisode(undefined)).toBeNull();
    expect(firstAvailableEpisode({})).toBeNull();
    expect(firstAvailableEpisode({ "2": [] })).toBeNull();
  });
});

describe("hasEpisode", () => {
  it("verifica la presenza nella mappa episodi", () => {
    const episodes = { "2": [9, 15, 17] };
    expect(hasEpisode(episodes, 2, 15)).toBe(true);
    expect(hasEpisode(episodes, 1, 1)).toBe(false);
    expect(hasEpisode(episodes, 2, 1)).toBe(false);
    expect(hasEpisode(null, 2, 9)).toBe(false);
  });
});
