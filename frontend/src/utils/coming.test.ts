// @ts-nocheck
import { comingBadge, comingDay, comingIsToday, comingOf, comingOut, comingSentence } from "./coming";

// «Oggi» = mercoledì 3 dicembre 2026, ore 10:00 (ora locale del test).
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 3, 10, 0, 0));
});
afterEach(() => jest.useRealTimers());

const item = (coming) => ({ id: 1, coming });

describe("In arrivo: dati del titolo", () => {
  test("comingOf accetta solo dati completi (data e piattaforma)", () => {
    expect(comingOf(item({ date: "2026-12-05", platform: "Netflix" }))).toEqual({ date: "2026-12-05", platform: "Netflix" });
    expect(comingOf(item({ date: "2026-12-05" }))).toBeNull();
    expect(comingOf(item(null))).toBeNull();
    expect(comingOf(undefined)).toBeNull();
  });

  test("comingOut: vero solo quando l'orario è passato o il server lo segna uscito", () => {
    expect(comingOut({ at: "2026-12-03T08:00:00Z", out: false })).toBe(true);
    expect(comingOut({ at: "2026-12-04T08:00:00Z" })).toBe(false);
    expect(comingOut({ out: true })).toBe(true);
    expect(comingOut({})).toBe(false);
    expect(comingOut(null)).toBe(false);
  });
});

describe("In arrivo: testi mostrati", () => {
  test("giorno relativo: oggi, domani, data estesa e anno se diverso", () => {
    expect(comingDay("2026-12-03")).toBe("oggi");
    expect(comingDay("2026-12-04")).toBe("domani");
    expect(comingDay("2026-12-12")).toBe("12 dicembre");
    expect(comingDay("2027-01-09")).toBe("9 gennaio 2027");
    expect(comingDay("non-una-data")).toBe("");
  });

  test("etichetta sulla copertina con orario", () => {
    expect(comingBadge(item({ date: "2026-12-03", platform: "Netflix", time: "18:00", at: "2026-12-03T17:00:00Z" }))).toBe("OGGI · 18:00");
    expect(comingBadge(item({ date: "2026-12-04", platform: "Netflix", time: "09:00" }))).toBe("DOMANI · 09:00");
    expect(comingBadge(item({ date: "2026-12-19", platform: "Netflix" }))).toBe("19 DIC");
    expect(comingBadge(item({ date: "2026-12-03", platform: "Netflix", out: true }))).toBe("USCITO");
    expect(comingBadge(item({ platform: "Netflix" }))).toBeNull();
  });

  test("frase «ARRIVA OGGI SU …» in maiuscolo con orario", () => {
    const c = { date: "2026-12-03", platform: "Prime Video", time: "18:00", at: "2026-12-03T17:00:00Z" };
    expect(comingIsToday(c)).toBe(true);
    expect(comingSentence(c)).toBe("ARRIVA OGGI SU PRIME VIDEO alle 18:00");
  });

  test("frase per una stagione futura e per un titolo già uscito", () => {
    expect(comingSentence({ date: "2026-12-12", platform: "Netflix", what: "stagione", season: 3, time: "09:00" }))
      .toBe("La stagione 3 arriva su Netflix il 12 dicembre alle 09:00");
    expect(comingSentence({ date: "2026-12-04", platform: "Disney+" })).toBe("Arriva su Disney+ domani");
    expect(comingSentence({ date: "2026-12-03", platform: "Netflix", time: "09:00", out: true }))
      .toBe("Uscito su Netflix da oggi (ore 09:00): lo stiamo aggiungendo al sito");
    expect(comingSentence(null)).toBe("");
  });
});
