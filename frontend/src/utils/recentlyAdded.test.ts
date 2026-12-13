// @ts-nocheck
import { isRecentlyAdded, parseAddedAt, RECENTLY_ADDED_DAYS } from "./recentlyAdded";

// «Adesso» = 13 dicembre 2026, ore 12:00 UTC.
const NOW = Date.parse("2026-12-13T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (time) => new Date(time).toISOString();

describe("Badge Appena aggiunto: soglia 14 giorni", () => {
  test("la soglia è di due settimane", () => {
    expect(RECENTLY_ADDED_DAYS).toBe(14);
  });

  test("titolo aggiunto oggi o pochi giorni fa: badge", () => {
    expect(isRecentlyAdded(iso(NOW - 60 * 1000), NOW)).toBe(true);
    expect(isRecentlyAdded(iso(NOW - 3 * DAY), NOW)).toBe(true);
    expect(isRecentlyAdded(iso(NOW - 13 * DAY), NOW)).toBe(true);
  });

  test("esattamente 14 giorni fa: badge; un istante dopo: niente badge", () => {
    expect(isRecentlyAdded(iso(NOW - 14 * DAY), NOW)).toBe(true);
    expect(isRecentlyAdded(iso(NOW - 14 * DAY - 1000), NOW)).toBe(false);
    expect(isRecentlyAdded(iso(NOW - 30 * DAY), NOW)).toBe(false);
  });

  test("data senza fuso orario è trattata come UTC", () => {
    // 11:59 UTC di oggi, senza Z: un'ora fa, non ora locale.
    expect(parseAddedAt("2026-12-13T11:59:00.849000")).toBe(Date.parse("2026-12-13T11:59:00.849Z"));
    expect(isRecentlyAdded("2026-12-13T11:59:00.849000", NOW)).toBe(true);
    expect(isRecentlyAdded("2026-11-20T11:59:00.849000", NOW)).toBe(false);
  });

  test("data con fuso orario esplicito viene rispettata", () => {
    expect(isRecentlyAdded("2026-12-13T13:30:00+01:00", NOW)).toBe(true);
    expect(isRecentlyAdded("2026-11-29T11:00:00+00:00", NOW)).toBe(false);
  });

  test("senza data o con data invalida: niente badge", () => {
    expect(isRecentlyAdded("", NOW)).toBe(false);
    expect(isRecentlyAdded(null, NOW)).toBe(false);
    expect(isRecentlyAdded(undefined, NOW)).toBe(false);
    expect(isRecentlyAdded("non-una-data", NOW)).toBe(false);
    expect(isRecentlyAdded(12345, NOW)).toBe(false);
  });

  test("data nel futuro: badge solo entro poche ore di tolleranza", () => {
    expect(isRecentlyAdded(iso(NOW + 2 * 60 * 60 * 1000), NOW)).toBe(true);
    expect(isRecentlyAdded(iso(NOW + 2 * DAY), NOW)).toBe(false);
  });
});
