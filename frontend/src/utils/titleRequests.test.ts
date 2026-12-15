// @ts-nocheck
import {
  buildTitleRequestPayload,
  findDuplicateRequest,
  isDuplicateError,
  parseYear,
  posterUrl,
  statusMeta,
} from "./titleRequests";

describe("titleRequests", () => {
  it("stati ed etichette italiane", () => {
    expect(statusMeta("pending").label).toBe("In attesa");
    expect(statusMeta("in_progress").label).toBe("In lavorazione");
    expect(statusMeta("added").label).toBe("Aggiunta");
    expect(statusMeta("sconosciuto").key).toBe("pending");
  });

  it("payload: omette i facoltativi vuoti, normalizza anno e tipo", () => {
    expect(buildTitleRequestPayload({ title: "  Dune  ", year: "2021", mediaType: "movie", tmdbId: 438631, posterPath: "/x.jpg", note: " 4K " }))
      .toEqual({ title: "Dune", media_type: "movie", year: 2021, tmdb_id: 438631, poster_path: "/x.jpg", note: "4K" });
    expect(buildTitleRequestPayload({ title: "Titolo libero", year: "", mediaType: "tv", note: "" }))
      .toEqual({ title: "Titolo libero", media_type: "tv" });
    expect(buildTitleRequestPayload({ title: "X", year: "abc", mediaType: "altro" }).media_type).toBe("movie");
  });

  it("anno plausibile e poster", () => {
    expect(parseYear("1999")).toBe(1999);
    expect(parseYear("1800")).toBeNull();
    expect(parseYear("")).toBeNull();
    expect(posterUrl("/a.jpg")).toBe("https://image.tmdb.org/t/p/w185/a.jpg");
    expect(posterUrl("https://cdn.example/a.jpg")).toBe("https://cdn.example/a.jpg");
    expect(posterUrl("")).toBe("");
  });

  it("anti-duplicato: TMDB, titolo normalizzato, chiuse escluse", () => {
    const mine = [
      { id: 1, title: "Città perduta", year: 2022, media_type: "movie", tmdb_id: 10, status: "pending" },
      { id: 2, title: "Vecchia", year: 2000, media_type: "tv", tmdb_id: 20, status: "rejected" },
      { id: 3, title: "Fatta", year: 2001, media_type: "movie", tmdb_id: 30, status: "added" },
    ];
    expect(findDuplicateRequest(mine, { title: "Altro nome", media_type: "movie", tmdb_id: 10 })?.id).toBe(1);
    expect(findDuplicateRequest(mine, { title: "citta perduta", year: 2022, media_type: "movie" })?.id).toBe(1);
    expect(findDuplicateRequest(mine, { title: "Città perduta", year: 1990, media_type: "movie" })).toBeNull();
    expect(findDuplicateRequest(mine, { title: "Città perduta", year: 2022, media_type: "tv" })).toBeNull();
    expect(findDuplicateRequest(mine, { title: "Vecchia", year: 2000, media_type: "tv", tmdb_id: 20 })).toBeNull();
    expect(findDuplicateRequest(mine, { title: "Fatta", year: 2001, media_type: "movie", tmdb_id: 30 })).toBeNull();
  });

  it("errore duplicato dal server", () => {
    expect(isDuplicateError(409, {})).toBe(true);
    expect(isDuplicateError(400, { detail: { code: "duplicate", message: "x" } })).toBe(true);
    expect(isDuplicateError(400, { detail: "Titolo già richiesto" })).toBe(true);
    expect(isDuplicateError(500, { detail: "Errore" })).toBe(false);
  });
});
