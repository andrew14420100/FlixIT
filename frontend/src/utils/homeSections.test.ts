// @ts-nocheck
import { buildHomeSections } from "./homeSections";

const catalog = [
  { tmdbId: 1, type: "movie", title: "Azione Uno", genre_ids: [28], popularity: 50, vote_average: 7, vote_count: 100 },
  { tmdbId: 2, type: "tv", title: "Serie Sci-Fi", genre_ids: [10765], popularity: 90, vote_average: 9, vote_count: 500 },
  { tmdbId: 3, type: "movie", title: "Commedia Tre", genre_ids: [35], popularity: 10, vote_average: 6, vote_count: 20 },
];

const bootstrapRows = [
  { key: "trending", name: "I titoli del momento", section_type: "trending", items: [{ tmdbId: 999, type: "movie" }, { tmdbId: 3, type: "movie" }] },
  { key: "top10", name: "Top 10 in Italia oggi", section_type: "top10", items: [{ tmdbId: 888, type: "movie" }] },
  { key: "comedy", name: "Commedia", section_type: "genre", genre_id: 35, items: [] },
  { key: "horror", name: "Horror", section_type: "genre", genre_id: 27, items: [] },
  { key: "science-fiction", name: "Fantascienza", section_type: "genre", genre_id: 878, items: [] },
];

test("Top 10 e generi non spariscono quando il bootstrap non interseca il catalogo", () => {
  const rows = buildHomeSections({ bootstrapRows, catalogItems: catalog });
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
  // Ordine: titoli del momento, Top 10, poi generi.
  expect(rows[0].section_type).toBe("trending");
  expect(rows[1].section_type).toBe("top10");
  // Trending: prima l'intersezione TMDB, poi catalogo per popolarità.
  expect(byKey.trending.items.map((i: any) => i.tmdbId)).toEqual([3, 2, 1]);
  // Top 10 riempita dal catalogo per voto, senza duplicati nella fila.
  expect(byKey.top10.items.map((i: any) => i.tmdbId)).toEqual([2, 1, 3]);
  // Genere con 1 titolo reale resta; genere senza titoli non compare.
  expect(byKey["genre-35"].items.map((i: any) => i.tmdbId)).toEqual([3]);
  expect(byKey["genre-27"]).toBeUndefined();
  // Equivalenza TV: 10765 conta come Fantascienza.
  expect(byKey["genre-878"].items.map((i: any) => i.tmdbId)).toEqual([2]);
  // Genere fuori dalle canoniche (Azione) aggiunto dal catalogo.
  expect(byKey["genre-28"].items.map((i: any) => i.tmdbId)).toEqual([1]);
  rows.forEach((row) => expect(row.items.length).toBeGreaterThanOrEqual(1));
});

test("sezioni piattaforme dai provider, almeno 1 titolo", () => {
  const rows = buildHomeSections({
    bootstrapRows,
    catalogItems: catalog,
    providersByKey: { "movie:1": ["Netflix"], "tv:2": ["Netflix", "Disney Plus"], "movie:3": [] },
  });
  const platforms = rows.filter((row) => row.section_type === "platform");
  expect(platforms.map((row) => row.name)).toEqual(["Netflix", "Disney Plus"]);
  expect(platforms[0].items.map((i: any) => i.tmdbId)).toEqual([2, 1]);
  expect(platforms[1].items).toHaveLength(1);
});

test("catalogo vuoto: nessuna sezione", () => {
  expect(buildHomeSections({ bootstrapRows, catalogItems: [] })).toEqual([]);
});
