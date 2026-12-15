// @ts-nocheck
import { activeSkip, creditsStart, markersComplete, mergeMarkers, nextAvailableEpisode, shouldStartNextCountdown } from "./episodeFlow";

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

describe("creditsStart", () => {
  it("usa credits_start del backend se plausibile", () => {
    expect(creditsStart({ credits_start: 2280 }, 2400)).toBe(2280);
    expect(creditsStart({ credits_start: 2280 }, 0)).toBe(2280);
  });
  it("scarta credits_start assurdi e ricade sulla stima", () => {
    expect(creditsStart({ credits_start: 600 }, 2400)).toBe(2400 - 48);
    expect(creditsStart({ credits_start: 2400 }, 2400)).toBe(2400 - 48);
    expect(creditsStart({ credits_start: 0 }, 2400)).toBe(2400 - 48);
    expect(creditsStart({ credits_start: "x" }, 2400)).toBe(2400 - 48);
  });
  it("stima prudente: 2% della coda, tra 35 e 70 secondi, solo da 10 minuti", () => {
    expect(creditsStart(null, 1200)).toBe(1200 - 35);
    expect(creditsStart(null, 2400)).toBe(2400 - 48);
    expect(creditsStart(null, 3600)).toBe(3600 - 70);
    expect(creditsStart(null, 600)).toBe(600 - 35);
    expect(creditsStart(null, 599)).toBeNull();
    expect(creditsStart(null, 0)).toBeNull();
    expect(creditsStart(null, NaN)).toBeNull();
  });
});

describe("shouldStartNextCountdown", () => {
  const base = { markers: { credits_start: 2280 }, duration: 2400, hasNext: true, playing: true };
  it("parte ai crediti in riproduzione", () => {
    expect(shouldStartNextCountdown({ ...base, currentTime: 2279 })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, currentTime: 2280 })).toBe(true);
    expect(shouldStartNextCountdown({ ...base, currentTime: 2350 })).toBe(true);
  });
  it("non parte da fermo, senza prossimo, già partito o annullato", () => {
    expect(shouldStartNextCountdown({ ...base, currentTime: 2300, playing: false })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, currentTime: 2300, hasNext: false })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, currentTime: 2300, alreadyStarted: true })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, currentTime: 2300, cancelled: true })).toBe(false);
  });
  it("a fine file decide il fallback ended, senza marker usa la stima", () => {
    expect(shouldStartNextCountdown({ ...base, currentTime: 2400 })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, markers: null, currentTime: 2351 })).toBe(false);
    expect(shouldStartNextCountdown({ ...base, markers: null, currentTime: 2352 })).toBe(true);
    expect(shouldStartNextCountdown({ ...base, markers: null, duration: 300, currentTime: 290 })).toBe(false);
  });
});

describe("markersComplete", () => {
  it("richiede intro e crediti, non il recap", () => {
    expect(markersComplete({ intro: { start: 40, end: 100 }, credits_start: 2280 })).toBe(true);
    expect(markersComplete({ intro: { start: 40, end: 100 } })).toBe(false);
    expect(markersComplete({ credits_start: 2280 })).toBe(false);
    expect(markersComplete({ intro: { start: 100, end: 40 }, credits_start: 2280 })).toBe(false);
    expect(markersComplete(null)).toBe(false);
  });
});

describe("mergeMarkers", () => {
  it("un polling incompleto non cancella marker noti (niente lampeggio)", () => {
    const known = { intro: { start: 45, end: 105 }, recap: null, credits_start: 2280 };
    expect(mergeMarkers(known, { intro: null, recap: null, credits_start: null })).toBe(known);
    expect(mergeMarkers(known, null)).toBe(known);
    expect(mergeMarkers(known, { intro: { start: 45, end: 105 }, credits_start: 2280 })).toBe(known);
  });
  it("accetta campi nuovi e correzioni valide", () => {
    const partial = { intro: { start: 45, end: 105 }, recap: null, credits_start: null };
    const merged = mergeMarkers(partial, { intro: null, recap: { start: 0, end: 45 }, credits_start: 2280 });
    expect(merged).toEqual({ intro: { start: 45, end: 105 }, recap: { start: 0, end: 45 }, credits_start: 2280 });
    expect(mergeMarkers(merged, { intro: { start: 46, end: 104 } }).intro).toEqual({ start: 46, end: 104 });
  });
});
