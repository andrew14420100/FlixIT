// @ts-nocheck
/**
 * Versione del sito e note di rilascio.
 *
 * Regola (versionamento semantico) a ogni modifica:
 *  - PATCH  (1.1.0 -> 1.1.1): correzioni e ritocchi che non aggiungono funzioni;
 *  - MINOR  (1.1.0 -> 1.2.0): nuove funzioni o miglioramenti visibili;
 *  - MAJOR  (1.x.x -> 2.0.0): rifacimenti completi del sito o di una sua parte principale.
 * Aggiungere sempre la nuova voce IN CIMA a RELEASES: la prima è la versione corrente.
 */

export const RELEASES = [
  {
    version: "1.2.0",
    date: "2026-11-26",
    title: "Testi, icone e playlist dei trailer",
    changes: [
      "Nuovo carattere più nitido: i testi in grassetto si leggono molto meglio in tutto il sito.",
      "Icone nuove, piene e più grandi nella scheda dei titoli, negli avvisi e nelle note di versione.",
      "Playlist dei trailer ridisegnata: alta quanto il player, numerata, con anteprime grandi, tipo e lingua di ogni video.",
      "Etichette, crediti e informazioni con più contrasto.",
      "L'immagine di sfondo della scheda ora resta ferma.",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-11-26",
    title: "Scheda dei titoli più curata",
    changes: [
      "L'immagine della scheda ora sfuma nello sfondo della pagina, senza bordi netti.",
      "Nuovo avviso quando un titolo non è ancora disponibile, con la possibilità di aggiungerlo subito alla tua lista.",
      "Immagini in qualità più alta: sfondi, loghi, episodi e copertine dei trailer.",
      "La descrizione mostra 4 righe: con “Mostra tutto” puoi leggerla per intero.",
      "Arrivano le note di versione: le trovi qui e nella campanella delle notifiche.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-26",
    title: "Nuova scheda dei titoli",
    changes: [
      "Scheda completamente ridisegnata con logo, voto, durata, generi e descrizione in evidenza.",
      "Cast, regia, audio e sottotitoli accanto alla descrizione.",
      "“La mia lista” e “Mi piace” funzionano e restano salvati.",
      "Episodi delle serie in italiano con scelta della stagione.",
      "Sezione “Trailer e video” con player e playlist.",
    ],
  },
];

export const APP_VERSION = RELEASES[0].version;
export const RELEASE_LINK = "#flixit-release-notes";
export const RELEASE_OPEN_EVENT = "flixit:open-release-notes";
export const RELEASE_SEEN_EVENT = "flixit:release-seen";
const SEEN_KEY = "flixit:release-seen";

export function hasSeenRelease(version = APP_VERSION) {
  try {
    return localStorage.getItem(SEEN_KEY) === version;
  } catch {
    return true;
  }
}

export function markReleaseSeen(version = APP_VERSION) {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_SEEN_EVENT, { detail: version }));
  } catch {}
}

export function openReleaseNotes() {
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_OPEN_EVENT));
  } catch {}
}

export function formatReleaseDate(iso) {
  try {
    return new Date(iso + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return iso;
  }
}
