// @ts-nocheck
import { activeSkip, nextAvailableEpisode } from "./episodeFlow";

describe("nextAvailableEpisode", () => {
  it("passa alla stagione successiva", () => {
    expect(nextAvailableEpisode({ 1: [1, 2], 2: [1] }, 1, 2)).toEqual({ season: 2, episode: 1 });
  });
  it("salta episodi mancanti e finisce all'ultimo", () => {
    expect(nextAvailableEpisode({ 2: [3, 5] }, 2, 3)).toEqual({ season: 2, episode: 5 });
    expect(nextAvailableEpisode({ 2: [3, 5] }, 2, 5)).toBeNull();
  });
});

describe("activeSkip", () => {
  const markers = { recap: { start: 0, end: 45 }, intro: { start: 45, end: 105 } };
  it("recap poi intro, poi niente", () => {
    expect(activeSkip(markers, 10)?.label).toBe("Salta");
    expect(activeSkip(markers, 60)?.label).toBe("Salta intro");
    expect(activeSkip(markers, 200)).toBeNull();
    expect(activeSkip(null, 10)).toBeNull();
    expect(activeSkip({ intro: { start: 90, end: 30 } }, 50)).toBeNull();
  });
});
