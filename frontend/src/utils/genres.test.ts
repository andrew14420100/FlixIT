// @ts-nocheck
import { genreNamesFromIds, italianGenreNames, translateGenreName } from "./genres";

test("generi da id TMDB in italiano (film e serie)", () => {
  expect(genreNamesFromIds([80, 10749, 14], "movie")).toEqual(["Crimine", "Romantico", "Fantastico"]);
  expect(genreNamesFromIds([10762, 10763, 10765, 10766, 10767], "tv"))
    .toEqual(["Bambini", "Notizie", "Fantascienza e fantastico", "Soap opera", "Talk show"]);
  expect(genreNamesFromIds([999999, 28, 28], "movie")).toEqual(["Azione"]);
});

test("nomi inglesi dalle API tradotti, duplicati rimossi", () => {
  expect(translateGenreName("Crime")).toBe("Crimine");
  expect(translateGenreName("Science Fiction")).toBe("Fantascienza");
  expect(italianGenreNames(["Action & Adventure", { id: 35, name: "Comedy" }, "Commedia"], "tv"))
    .toEqual(["Azione e avventura", "Commedia"]);
  expect(italianGenreNames("Crime")).toEqual([]);
});
