// @ts-nocheck
import { parseBunnyUrlImport } from "./bunnyUrlImport";

describe("parseBunnyUrlImport", () => {
  it("genera i titoli SxxExx da titolo base, stagione ed episodio iniziale", () => {
    const result = parseBunnyUrlImport(
      "https://cdn.example.com/a.mp4?token=firmato\nhttps://cdn.example.com/b.mkv",
      { baseTitle: "La Serie", season: 2, startEpisode: 9 },
    );
    expect(result.errors).toEqual([]);
    expect(result.items.map((item) => item.title)).toEqual(["La Serie S02E09", "La Serie S02E10"]);
  });

  it("usa il titolo esplicito e non consuma un numero episodio", () => {
    const result = parseBunnyUrlImport(
      "Speciale | https://cdn.example.com/speciale.mp4\nhttps://cdn.example.com/e1.mp4",
      { baseTitle: "La Serie", season: "1", startEpisode: 1 },
    );
    expect(result.items.map((item) => item.title)).toEqual(["Speciale", "La Serie S01E01"]);
  });

  it("con solo titolo base e una riga usa il titolo base", () => {
    const result = parseBunnyUrlImport("https://cdn.example.com/film.webm", { baseTitle: "Il Film" });
    expect(result.errors).toEqual([]);
    expect(result.items[0].title).toBe("Il Film");
  });

  it("segnala pagine/player e righe senza titolo", () => {
    const result = parseBunnyUrlImport(
      "Titolo | https://example.com/guarda/123\nhttps://cdn.example.com/e1.mp4",
      {},
    );
    expect(result.items).toEqual([]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0].message).toContain("link diretto al file");
  });
});
