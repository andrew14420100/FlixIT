// Sezioni della home costruite sul catalogo reale.
//
// Causa delle sezioni sparite dal vivo (v2.47.1): le righe del bootstrap sono
// liste TMDB (trending/top10/generi) e in home venivano prima filtrate sui
// titoli davvero guardabili (21) e poi deduplicate globalmente, con
// «Appena aggiunti» che reclamava per prima tutto il catalogo: Top 10,
// generi e piattaforme restavano a zero titoli e sparivano.
//
// Qui ogni sezione si riempie dal catalogo reale con il proprio criterio
// (tendenze TMDB + popolarità, Top 10 TMDB + voto, generi da genre_ids,
// piattaforme dai provider IT): dentro una fila niente duplicati, tra file
// diverse un titolo può ricomparire (come su Netflix) ma nessuna sezione
// con almeno 1 titolo reale viene svuotata dalla dedupe.
import { genreNameById, translateGenreName } from "./genres";

export type HomeRow = {
  key: string;
  name: string;
  section_type: string;
  genre_id?: number;
  items: any[];
  /** Candidati ordinati oltre `items` (Top 10: riserve se una locandina manca). */
  candidates?: any[];
};

export function homeItemKey(item: any): string {
  const id = Number(item?.tmdbId || item?.tmdb_id || item?.id || 0);
  if (!id) return "";
  const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
  return `${type}:${id}`;
}

// Nomi piattaforma canonici (stessi di «Le mie piattaforme» / backend
// user_features.PLATFORMS) e varianti TMDB/JustWatch che devono confluire
// nella stessa fila: canali Amazon/Apple TV, piani con pubblicità
// («Netflix basic with Ads» non è una piattaforma a sé) e vecchi nomi
// («Disney Plus», «Max», «Amazon Prime Video», «Apple TV Plus»).
const PLATFORM_ALIASES: Record<string, string> = {
  netflix: "Netflix",
  primevideo: "Prime Video",
  amazonprimevideo: "Prime Video",
  disneyplus: "Disney+",
  appletv: "Apple TV",
  appletvplus: "Apple TV",
  hbomax: "HBO Max",
  max: "HBO Max",
  now: "NOW",
  nowtv: "NOW",
  skygo: "Sky Go",
  paramountplus: "Paramount+",
  raiplay: "RaiPlay",
  mediasetinfinity: "Mediaset Infinity",
  timvision: "TIMVISION",
  discoveryplus: "Discovery+",
  discovery: "Discovery+",
  mubi: "MUBI",
  crunchyroll: "Crunchyroll",
  plutotv: "Pluto TV",
};

export const KNOWN_PLATFORMS = new Set([
  "Netflix", "Prime Video", "Disney+", "Apple TV", "HBO Max", "NOW", "Sky Go",
  "Paramount+", "RaiPlay", "Mediaset Infinity", "TIMVISION", "Discovery+",
  "MUBI", "Crunchyroll", "Pluto TV",
]);

const PLATFORM_SUFFIXES = [
  " standard with ads",
  " basic with ads",
  " amazon channel",
  " apple tv channel",
  " with ads",
  " basic",
  " standard",
];

/**
 * Nome piattaforma canonico da un nome provider IT grezzo, "" se vuoto.
 * Solo normalizzazione del nome: l'appartenenza di un titolo a una fila
 * piattaforma resta decisa esclusivamente dalla sua lista provider IT,
 * mai da campi del catalogo (platform/provider/coming) o da righe bootstrap.
 */
export function canonicalPlatformName(raw: any): string {
  let name = String(raw || "").trim().replace(/\s+/g, " ");
  if (!name) return "";
  // Suffissi ripetuti («HBO Max Amazon Channel», «Netflix basic with Ads»):
  // vanno tolti dal più lungo, più volte, o resta «Netflix basic».
  let changed = true;
  while (changed) {
    changed = false;
    const low = name.toLowerCase();
    for (const suffix of PLATFORM_SUFFIXES) {
      if (low.endsWith(suffix) && name.length > suffix.length) {
        name = name.slice(0, -suffix.length).trim();
        changed = true;
        break;
      }
    }
  }
  const norm = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]/g, "");
  return PLATFORM_ALIASES[norm] || name;
}

// Generi serie TMDB equivalenti ai generi film delle sezioni canoniche.
const GENRE_EQUIVALENTS: Record<number, number[]> = {
  28: [28, 10759], // Azione (+ Azione e avventura TV)
  12: [12, 10759], // Avventura
  878: [878, 10765], // Fantascienza (+ Sci-Fi & Fantasy TV)
  14: [14, 10765], // Fantastico
  10751: [10751, 10762], // Famiglia (+ Bambini TV)
  10752: [10752, 10768], // Guerra (+ Guerra e politica TV)
};


function popularity(item: any): number {
  return Number(item?.popularity || 0);
}
function rating(item: any): number {
  const votes = Number(item?.vote_count || 0);
  return Number(item?.vote_average || 0) * Math.log10(votes + 10);
}
function byPopularity(a: any, b: any): number {
  return popularity(b) - popularity(a) || rating(b) - rating(a);
}
function byRating(a: any, b: any): number {
  return rating(b) - rating(a) || popularity(b) - popularity(a);
}

/** Unisce liste preservando l'ordine, senza duplicati dentro la fila. */
function mergeUnique(limit: number, ...lists: any[][]): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const list of lists) {
    for (const item of list || []) {
      const key = homeItemKey(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function buildHomeSections({
  bootstrapRows = [],
  catalogItems = [],
  providersByKey = {},
  includePlatforms = true,
}: {
  bootstrapRows?: any[];
  catalogItems?: any[];
  providersByKey?: Record<string, string[] | undefined>;
  includePlatforms?: boolean;
}): HomeRow[] {
  const catalog = mergeUnique(Number.MAX_SAFE_INTEGER, catalogItems);
  if (!catalog.length) return [];
  const catalogByKey = new Map(catalog.map((item) => [homeItemKey(item), item]));
  // Le righe bootstrap portano l'ordine TMDB; la scheda mostrata è quella
  // del catalogo reale (artwork/genere già risolti dall'archivio).
  const inCatalog = (items: any[]) =>
    mergeUnique(
      Number.MAX_SAFE_INTEGER,
      (items || []).map((item) => catalogByKey.get(homeItemKey(item))).filter(Boolean)
    );

  const rows: HomeRow[] = [];
  const bootstrap = (bootstrapRows || []).filter(
    (row) => row && row.section_type !== "upcoming"
  );
  const rowOf = (type: string) => bootstrap.find((row) => row.section_type === type);

  // I titoli del momento: ordine trending TMDB, poi il resto del catalogo
  // per popolarità. Mai vuota se il catalogo ha titoli.
  const trendingRow = rowOf("trending");
  rows.push({
    key: "trending",
    name: trendingRow?.name || "I titoli del momento",
    section_type: "trending",
    items: mergeUnique(20, inCatalog(trendingRow?.items || []), catalog.slice().sort(byPopularity)),
  });

  // Top 10: classifica TMDB Italia per i titoli guardabili, riempita con i
  // meglio votati del catalogo. `items` sono i primi 10, `candidates` porta
  // anche le riserve ordinate: se in rendering una locandina non è pronta
  // (o un filtro toglie un titolo) Top10Row pesca l'11°, il 12°… invece di
  // mostrare 9 card con un numero mancante. Nessun titolo viene escluso
  // per accesso anticipato: resta in classifica con il suo badge.
  const top10Row = rowOf("top10");
  const top10Candidates = mergeUnique(
    30,
    inCatalog(top10Row?.items || []),
    catalog.slice().sort(byRating)
  );
  rows.push({
    key: "top10",
    name: top10Row?.name || "Top 10 in Italia oggi",
    section_type: "top10",
    items: top10Candidates.slice(0, 10),
    candidates: top10Candidates,
  });

  // Generi: ordine canonico del bootstrap, appartenenza da genre_ids del
  // catalogo reale (con equivalenze TV) unita all'intersezione bootstrap.
  const genreRows = bootstrap.filter((row) => row.section_type === "genre" && row.genre_id);
  const seenGenreIds = new Set<number>();
  const genreSection = (genreId: number, name: string, bootstrapItems: any[]): HomeRow | null => {
    const wanted = new Set(GENRE_EQUIVALENTS[genreId] || [genreId]);
    const members = catalog
      .filter((item) => (item?.genre_ids || []).some((id: any) => wanted.has(Number(id))))
      .sort(byPopularity);
    const items = mergeUnique(20, inCatalog(bootstrapItems), members);
    if (items.length < 1) return null;
    return {
      key: `genre-${genreId}`,
      name: translateGenreName(name) || genreNameById(genreId) || name,
      section_type: "genre",
      genre_id: genreId,
      items,
    };
  };
  for (const row of genreRows) {
    const genreId = Number(row.genre_id);
    if (seenGenreIds.has(genreId)) continue;
    seenGenreIds.add(genreId);
    const section = genreSection(genreId, row.name, row.items || []);
    if (section) rows.push(section);
  }
  // Generi presenti nel catalogo ma non nelle sezioni canoniche (es.
  // Avventura, Crimine TV): compaiono appena hanno almeno 1 titolo.
  // Coperti solo i generi equivalenti a una sezione canonica davvero presente.
  const coveredGenreIds = new Set(
    Array.from(seenGenreIds).flatMap((id) => GENRE_EQUIVALENTS[id] || [id])
  );
  const extraGenreCounts = new Map<number, number>();
  for (const item of catalog) {
    for (const rawId of item?.genre_ids || []) {
      const id = Number(rawId);
      if (!id || seenGenreIds.has(id) || coveredGenreIds.has(id)) continue;
      if (!genreNameById(id, item?.type)) continue;
      extraGenreCounts.set(id, (extraGenreCounts.get(id) || 0) + 1);
    }
  }
  Array.from(extraGenreCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .forEach(([genreId]) => {
      const section = genreSection(genreId, genreNameById(genreId), []);
      if (section) rows.push(section);
    });

  // Piattaforme: SOLO titoli del catalogo la cui lista provider IT (TMDB,
  // già usata per «Le mie piattaforme») contiene quella piattaforma.
  // Niente riempimento con titoli di altre piattaforme, niente fallback dal
  // catalogo o dalle righe bootstrap: una fila con 1 titolo reale resta con
  // quel titolo, una piattaforma senza titoli reali non compare.
  if (includePlatforms) {
    const byPlatform = new Map<string, any[]>();
    for (const item of catalog.slice().sort(byPopularity)) {
      const names = new Set(
        (providersByKey[homeItemKey(item)] || [])
          .map(canonicalPlatformName)
          .filter((name) => KNOWN_PLATFORMS.has(name))
      );
      for (const name of Array.from(names)) {
        if (!byPlatform.has(name)) byPlatform.set(name, []);
        byPlatform.get(name)!.push(item);
      }
    }
    Array.from(byPlatform.entries())
      .filter(([, items]) => items.length >= 1)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "it"))
      // Niente tetto al numero di file: una piattaforma con almeno 1 titolo
      // reale resta visibile anche se le piattaforme sono più di dieci.
      .forEach(([name, items]) => {
        rows.push({
          key: `platform-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          name,
          section_type: "platform",
          // La card deve dichiarare la piattaforma di QUESTA fila: un titolo
          // multi-piattaforma (es. Prime Video + NOW) nella fila NOW non può
          // portare l'etichetta del primo provider IT (Prime Video).
          items: mergeUnique(20, items).map((item) => ({ ...item, row_platform: name })),
        });
      });
  }

  // Titoli che nessuna sezione sopra raccoglie: restano visibili in home.
  const covered = new Set(rows.flatMap((row) => row.items.map(homeItemKey)));
  const uncovered = catalog.filter((item) => !covered.has(homeItemKey(item)));
  if (uncovered.length) {
    rows.push({ key: "da-guardare", name: "Da guardare", section_type: "catalog", items: uncovered.slice(0, 20) });
  }

  return rows.filter((row) => row.items.length >= 1);
}
