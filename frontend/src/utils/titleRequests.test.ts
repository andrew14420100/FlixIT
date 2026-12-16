// @ts-nocheck
import {
  buildCommunityQuery,
  buildTitleRequestPayload,
  findDuplicateRequest,
  isDuplicateError,
  isOpenStatus,
  normalizeTitleRequestStats,
  parseYear,
  posterUrl,
  statusMeta,
  supportActionState,
  supportLabel,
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

  it("stati aperti, descrizioni e etichetta sostegni", () => {
    expect(isOpenStatus("pending")).toBe(true);
    expect(isOpenStatus("in_progress")).toBe(true);
    expect(isOpenStatus("added")).toBe(false);
    expect(statusMeta("added").description).toContain("catalogo");
    expect(supportLabel(0)).toBe("Nessun sostegno ancora");
    expect(supportLabel(1)).toBe("1 sostegno");
    expect(supportLabel(12)).toBe("12 sostegni");
    expect(supportLabel(undefined)).toBe("Nessun sostegno ancora");
  });

  it("pulsante sostegno: ospite, mia, sostenuta, chiusa", () => {
    const open = { status: "pending", is_mine: false, supported_by_me: false };
    expect(supportActionState(open, false)).toBe("login");
    expect(supportActionState(open, true)).toBe("support");
    expect(supportActionState({ ...open, supported_by_me: true }, true)).toBe("supported");
    expect(supportActionState({ ...open, is_mine: true }, true)).toBe("mine");
    expect(supportActionState({ ...open, status: "added" }, true)).toBe("closed");
    expect(supportActionState({ ...open, status: "rejected" }, false)).toBe("closed");
    expect(supportActionState(null, true)).toBe("closed");
  });

  it("query lista pubblica: filtri, default omessi, valori ripuliti", () => {
    const params = new URLSearchParams(buildCommunityQuery({}));
    expect(params.get("sort")).toBe("popular");
    expect(params.has("status")).toBe(false);
    expect(params.has("q")).toBe(false);
    const filtered = new URLSearchParams(buildCommunityQuery({
      q: "  dune ", status: "added", mediaType: "tv", sort: "recent", page: 2, limit: 500,
    }));
    expect(filtered.get("q")).toBe("dune");
    expect(filtered.get("status")).toBe("added");
    expect(filtered.get("media_type")).toBe("tv");
    expect(filtered.get("limit")).toBe("100");
    expect(new URLSearchParams(buildCommunityQuery({ sort: "boh", mediaType: "boh" })).get("sort")).toBe("popular");
  });

  it("statistiche reali o niente", () => {
    expect(normalizeTitleRequestStats({})).toBeNull();
    expect(normalizeTitleRequestStats(null)).toBeNull();
    const stats = normalizeTitleRequestStats({
      stats: { open: 3, added: 2, in_progress: 1, total: 6, total_support: 9,
        counts: { pending: 2, accepted: 1, added: 2, rejected: 1 } },
    });
    expect(stats).toMatchObject({ open: 3, added: 2, inProgress: 1, total: 6, totalSupport: 9 });
    expect(stats.counts.in_progress).toBe(0);
  });

  it("errore duplicato dal server", () => {
    expect(isDuplicateError(409, {})).toBe(true);
    expect(isDuplicateError(400, { detail: { code: "duplicate", message: "x" } })).toBe(true);
    expect(isDuplicateError(400, { detail: "Titolo già richiesto" })).toBe(true);
    expect(isDuplicateError(500, { detail: "Errore" })).toBe(false);
  });
});
