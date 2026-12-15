// Generi sempre in italiano: mappa per id TMDB (film e serie) e traduzione
// dei nomi che arrivano già scritti (spesso in inglese) dalle API.
export const MOVIE_GENRES_IT: Record<number, string> = {
  28: "Azione", 12: "Avventura", 16: "Animazione", 35: "Commedia",
  80: "Crimine", 99: "Documentario", 18: "Dramma", 10751: "Famiglia",
  14: "Fantastico", 36: "Storia", 27: "Horror", 10402: "Musica",
  9648: "Mistero", 10749: "Romantico", 878: "Fantascienza",
  10770: "Film TV", 53: "Thriller", 10752: "Guerra", 37: "Western",
};
export const TV_GENRES_IT: Record<number, string> = {
  10759: "Azione e avventura", 16: "Animazione", 35: "Commedia",
  80: "Crimine", 99: "Documentario", 18: "Dramma", 10751: "Famiglia",
  10762: "Bambini", 9648: "Mistero", 10763: "Notizie", 10764: "Reality",
  10765: "Fantascienza e fantastico", 10766: "Soap opera",
  10767: "Talk show", 10768: "Guerra e politica", 37: "Western",
};

const NAME_IT: Record<string, string> = {
  action: "Azione", adventure: "Avventura", animation: "Animazione",
  comedy: "Commedia", crime: "Crimine", documentary: "Documentario",
  drama: "Dramma", family: "Famiglia", fantasy: "Fantastico",
  history: "Storia", horror: "Horror", music: "Musica", mystery: "Mistero",
  romance: "Romantico", "science fiction": "Fantascienza",
  "sci-fi": "Fantascienza", "tv movie": "Film TV", thriller: "Thriller",
  war: "Guerra", western: "Western", kids: "Bambini", news: "Notizie",
  reality: "Reality", soap: "Soap opera", talk: "Talk show",
  "action & adventure": "Azione e avventura",
  "action and adventure": "Azione e avventura",
  "azione e avventura": "Azione e avventura",
  "sci-fi & fantasy": "Fantascienza e fantastico",
  "sci-fi and fantasy": "Fantascienza e fantastico",
  "sci-fi e fantasy": "Fantascienza e fantastico",
  "science fiction & fantasy": "Fantascienza e fantastico",
  "war & politics": "Guerra e politica",
  "war and politics": "Guerra e politica",
  "guerra e politica": "Guerra e politica",
  // Già italiani (o termini d'uso italiano): forma canonica con maiuscola.
  azione: "Azione", avventura: "Avventura", animazione: "Animazione",
  commedia: "Commedia", crimine: "Crimine", documentario: "Documentario",
  dramma: "Dramma", famiglia: "Famiglia", fantastico: "Fantastico",
  storia: "Storia", musica: "Musica", mistero: "Mistero",
  romantico: "Romantico", sentimentale: "Romantico",
  fantascienza: "Fantascienza", "film tv": "Film TV", guerra: "Guerra",
  bambini: "Bambini", ragazzi: "Bambini", notizie: "Notizie",
  "soap opera": "Soap opera", "talk show": "Talk show",
};

export function translateGenreName(name: unknown): string {
  const text = String(name || "").trim();
  if (!text) return "";
  return NAME_IT[text.toLocaleLowerCase("it-IT")] || text;
}

export function genreNameById(id: unknown, type?: string): string {
  const n = Number(id);
  if (!Number.isFinite(n)) return "";
  const table = type === "tv" ? TV_GENRES_IT : MOVIE_GENRES_IT;
  return table[n] || TV_GENRES_IT[n] || MOVIE_GENRES_IT[n] || "";
}

export function genreNamesFromIds(ids: unknown, type?: string): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(new Set(ids.map((id) => genreNameById(id, type)).filter(Boolean)));
}

/** Nomi (stringhe o {id,name}) -> nomi italiani senza duplicati. */
export function italianGenreNames(values: unknown, type?: string): string[] {
  if (!Array.isArray(values)) return [];
  const names = values.map((entry: any) => {
    if (typeof entry === "string") return translateGenreName(entry);
    if (entry && typeof entry === "object") {
      return genreNameById(entry.id, type) || translateGenreName(entry.name || entry.label || "");
    }
    return "";
  }).filter(Boolean);
  return Array.from(new Set(names));
}
