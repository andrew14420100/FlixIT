// @ts-nocheck
import { buildHomeSections, canonicalPlatformName } from "./homeSections";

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

test("Top 10 con catalogo da 26 titoli: 10 in fila più riserve, duplicati e accesso anticipato senza buchi", () => {
  const items = Array.from({ length: 26 }, (_, i) => ({
    tmdbId: 200 + i,
    type: i % 5 === 0 ? "tv" : "movie",
    title: `Titolo ${i + 1}`,
    genre_ids: [18],
    popularity: 100 - i,
    vote_average: 9 - i / 10,
    vote_count: 1000 - i,
    // I nuovi arrivi in accesso anticipato restano in classifica.
    ...(i < 4 ? { early_until: "2026-12-17T09:00:00Z" } : {}),
  }));
  const rows = buildHomeSections({
    bootstrapRows: [
      // Duplicati e titoli fuori catalogo nella classifica TMDB non creano buchi.
      { key: "top10", name: "Top 10 in Italia oggi", section_type: "top10", items: [
        { tmdbId: 200, type: "tv" }, { tmdbId: 200, type: "tv" },
        { tmdbId: 999, type: "movie" }, { tmdbId: 201, type: "movie" },
      ] },
    ],
    // Duplicato anche nel catalogo: contato una volta sola.
    catalogItems: [...items, { ...items[1] }],
  });
  const top10 = rows.find((row) => row.section_type === "top10");
  expect(top10.items).toHaveLength(10);
  expect(new Set(top10.items.map((i: any) => `${i.type}:${i.tmdbId}`)).size).toBe(10);
  // Riserve ordinate per sostituire una locandina mancante in rendering.
  expect(top10.candidates).toHaveLength(26);
  expect(top10.candidates.slice(0, 10)).toEqual(top10.items);
  expect(top10.items.some((i: any) => i.early_until)).toBe(true);
});

test("sezioni piattaforme dai provider, almeno 1 titolo", () => {
  const rows = buildHomeSections({
    bootstrapRows,
    catalogItems: catalog,
    providersByKey: { "movie:1": ["Netflix"], "tv:2": ["Netflix", "Disney Plus"], "movie:3": [] },
  });
  const platforms = rows.filter((row) => row.section_type === "platform");
  // «Disney Plus» è normalizzato nel nome canonico «Disney+».
  expect(platforms.map((row) => row.name)).toEqual(["Netflix", "Disney+"]);
  expect(platforms[0].items.map((i: any) => i.tmdbId)).toEqual([2, 1]);
  expect(platforms[1].items).toHaveLength(1);
});

test("file piattaforma senza riempimento: solo titoli reali di quella piattaforma", () => {
  const items = [
    { tmdbId: 10, type: "movie", title: "Film Disney", genre_ids: [12], popularity: 90 },
    { tmdbId: 11, type: "movie", title: "Film Netflix", genre_ids: [28], popularity: 80 },
    { tmdbId: 12, type: "tv", title: "Serie HBO", genre_ids: [18], popularity: 70 },
    { tmdbId: 13, type: "movie", title: "Film Prime", genre_ids: [35], popularity: 60 },
  ];
  const rows = buildHomeSections({
    // Una riga piattaforma nel bootstrap (o campi platform/coming sul
    // catalogo) non deve mai riempire le file: contano solo i provider IT.
    bootstrapRows: [
      ...bootstrapRows,
      { key: "netflix", name: "Netflix", section_type: "platform", items: [{ tmdbId: 10, type: "movie" }, { tmdbId: 13, type: "movie" }] },
      { key: "hbo-max", name: "HBO Max", section_type: "platform", items: [{ tmdbId: 11, type: "movie" }] },
    ],
    catalogItems: items.map((item) => ({ ...item, platform: "Netflix", coming: { platform: "HBO Max" } })),
    providersByKey: {
      "movie:10": ["Disney+"],
      "movie:11": ["Netflix basic with Ads"],
      "tv:12": ["Max"],
      "movie:13": ["Amazon Prime Video"],
    },
  });
  const platforms = Object.fromEntries(
    rows.filter((row) => row.section_type === "platform").map((row) => [row.name, row.items.map((i: any) => i.tmdbId)])
  );
  // Netflix contiene solo il titolo Netflix (niente Disney/Prime di riempimento),
  // HBO Max resta con il suo unico titolo reale, varianti confluiscono nel nome canonico.
  expect(platforms).toEqual({
    Netflix: [11],
    "Disney+": [10],
    "HBO Max": [12],
    "Prime Video": [13],
  });
});

test("piattaforma senza titoli reali non compare; provider non ancora arrivati, nessuna fila", () => {
  const rows = buildHomeSections({
    bootstrapRows,
    catalogItems: catalog,
    providersByKey: { "movie:1": ["Disney+"], "tv:2": [], "movie:3": undefined },
  });
  const platforms = rows.filter((row) => row.section_type === "platform");
  expect(platforms.map((row) => row.name)).toEqual(["Disney+"]);
  expect(platforms[0].items.map((i: any) => i.tmdbId)).toEqual([1]);
});

test("canonicalPlatformName: canali, piani con pubblicità e vecchi nomi", () => {
  expect(canonicalPlatformName("Netflix basic with Ads")).toBe("Netflix");
  expect(canonicalPlatformName("Netflix Standard with Ads")).toBe("Netflix");
  expect(canonicalPlatformName("HBO Max Amazon Channel")).toBe("HBO Max");
  expect(canonicalPlatformName("Max")).toBe("HBO Max");
  expect(canonicalPlatformName("Disney Plus")).toBe("Disney+");
  expect(canonicalPlatformName("Amazon Prime Video")).toBe("Prime Video");
  expect(canonicalPlatformName("Apple TV Plus")).toBe("Apple TV");
  expect(canonicalPlatformName("Paramount Plus")).toBe("Paramount+");
  expect(canonicalPlatformName("Now TV")).toBe("NOW");
  expect(canonicalPlatformName("")).toBe("");
  expect(canonicalPlatformName(null)).toBe("");
});

test("più di dieci piattaforme con 1 titolo reale: nessuna sezione tagliata", () => {
  const names = ["Netflix", "Disney+", "Prime Video", "Apple TV", "HBO Max", "NOW", "Sky Go",
    "Paramount+", "RaiPlay", "Mediaset Infinity", "TIMVISION", "Discovery+"];
  const items = names.map((name, i) => ({
    tmdbId: 100 + i, type: "movie", title: `Titolo ${name}`, genre_ids: [18], popularity: 100 - i,
  }));
  const providersByKey = Object.fromEntries(names.map((name, i) => [`movie:${100 + i}`, [name]]));
  const rows = buildHomeSections({ bootstrapRows, catalogItems: items, providersByKey });
  const platforms = rows.filter((row) => row.section_type === "platform");
  expect(platforms.map((row) => row.name).sort()).toEqual([...names].sort());
  platforms.forEach((row) => expect(row.items).toHaveLength(1));
});

test("catalogo vuoto: nessuna sezione", () => {
  expect(buildHomeSections({ bootstrapRows, catalogItems: [] })).toEqual([]);
});

test("titolo multi-piattaforma: ogni fila porta la propria etichetta card", () => {
  const items = [
    { tmdbId: 20, type: "movie", title: "Film Prime e NOW", genre_ids: [28], popularity: 90, platform: "Prime Video" },
    { tmdbId: 21, type: "movie", title: "Film solo TIMVISION", genre_ids: [35], popularity: 80 },
  ];
  const rows = buildHomeSections({
    bootstrapRows,
    catalogItems: items,
    providersByKey: {
      "movie:20": ["Prime Video", "NOW", "Paramount+", "Sky Go", "Provider Sconosciuto"],
      "movie:21": ["TIMVISION"],
    },
  });
  const platforms = Object.fromEntries(
    rows.filter((row) => row.section_type === "platform").map((row) => [row.name, row.items])
  );
  // Stesso titolo in più file reali, ma row_platform è sempre la fila ospite:
  // nella fila NOW/Paramount+/Sky Go la card non dichiara Prime Video.
  expect(Object.keys(platforms).sort()).toEqual(["NOW", "Paramount+", "Prime Video", "Sky Go", "TIMVISION"]);
  for (const [name, rowItems] of Object.entries(platforms)) {
    rowItems.forEach((item: any) => expect(item.row_platform).toBe(name));
  }
  expect(platforms.TIMVISION).toHaveLength(1);
  expect(platforms["Provider Sconosciuto"]).toBeUndefined();
});
