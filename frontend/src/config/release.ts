// @ts-nocheck
/**
 * Versione del sito e note di rilascio.
 *
 * Regola (versionamento semantico) a ogni modifica:
 *  - PATCH  (1.3.0 -> 1.3.1): correzioni e ritocchi che non aggiungono funzioni;
 *  - MINOR  (1.3.0 -> 1.4.0): nuove funzioni o miglioramenti visibili;
 *  - MAJOR  (1.x.x -> 2.0.0): rifacimenti completi del sito o di una sua parte principale.
 * Aggiungere sempre la nuova voce IN CIMA a RELEASES (la prima è la versione corrente),
 * con releasedAt = data e ora esatte del rilascio: da lì la campanella calcola "x min fa".
 */

export const RELEASES = [
  {
    version: "2.49.4",
    releasedAt: "2026-12-18T22:39:00Z",
    title: "Anteprime hover centrate e card senza oscuramento",
    changes: [
      { text: "Le anteprime hover delle locandine sono centrate sul poster e proporzionate alla card; la copertina originale si nasconde senza lasciare riquadri grigi.", kind: "fix" },
      { text: "Le altre card della fila restano luminose durante l'anteprima.", kind: "fix" },
    ],
  },
  {
    version: "2.49.3",
    releasedAt: "2026-12-17T19:10:54Z",
    title: "Logo Hero e menu download corretti davvero",
    changes: [
      { text: "Nella **Hero** il **logo ufficiale** resta visibile sopra trailer e backdrop su telefono e computer; a fine trailer la copertina titolata non crea più **doppioni** con il nome scritto.", kind: "fix" },
      { text: "Il menu **Scarica** su computer si ribalta e si adatta allo schermo: **720p, 1080p, 2K e 4K UHD MKV** restano interamente sopra Trailer, cast e altre sezioni.", kind: "fix" },
    ],
  },
  {
    version: "2.49.2",
    releasedAt: "2026-12-17T18:12:52Z",
    title: "Pulsante Scarica, qualità e logo Hero corretti",
    changes: [
      { text: "Il pulsante **Scarica** è rifatto nello stile della home e della scheda: **vetro nero e bianco con accento rosso**, stessa altezza delle altre azioni su film e serie, tessera grande sugli episodi e controllo coerente nel player.", kind: "improve" },
      { text: "La scelta qualità **720p, 1080p, 2K e 4K UHD MKV** si apre sempre sopra pagina, header e barra inferiore: sul telefono è un foglio grande e toccabile sopra la barra, su computer un pannello ancorato che non esce dallo schermo, anche nel player a schermo intero.", kind: "fix" },
      { text: "Nella **Hero** torna il **logo ufficiale del titolo** su telefono e computer, anche sopra il trailer; il nome scritto normale resta solo quando il logo non esiste, senza doppioni.", kind: "fix" },
    ],
  },
  {
    version: "2.49.1",
    releasedAt: "2026-12-17T16:05:03Z",
    title: "Download 2K reale per Unlimited",
    changes: [
      { text: "Disponibile download 2K per gli utenti Unlimited.", kind: "improve" },
    ],
  },
  {
    version: "2.49.0",
    releasedAt: "2026-12-17T15:00:00Z",
    title: "Miglioramenti e correzioni",
    changes: [
      { text: "Miglioramenti generali all'esperienza.", kind: "improve" },
    ],
  },
  {
    version: "2.48.0",
    releasedAt: "2026-12-16T15:00:00Z",
    title: "Miglioramenti",
    changes: [
      { text: "Aggiornamenti e correzioni varie.", kind: "improve" },
    ],
  },
];

export const APP_VERSION = "2.49.4";
export const RELEASE_LINK = "#flixit-release-notes";
export const RELEASE_OPEN_EVENT = "flixit:open-release-notes";
export const RELEASE_SEEN_EVENT = "flixit:release-seen";

export function latestVisibleVersion() {
  return RELEASES[0]?.version ?? APP_VERSION;
}

export function findRelease(version) {
  return RELEASES.find((release) => release.version === version);
}

export function releaseTime(release) {
  return release?.releasedAt ?? new Date().toISOString();
}

export function hasSeenRelease(version = latestVisibleVersion()) {
  return readReleaseVersions().has(String(version));
}

export function readReleaseVersions() {
  try {
    const raw = localStorage.getItem(READ_KEY);
    return new Set(JSON.parse(raw || "[]"));
  } catch {
    return new Set();
  }
}

export function markReleasesRead(versions) {
  try {
    const read = readReleaseVersions();
    (versions || []).forEach((version) => read.add(String(version)));
    localStorage.setItem(READ_KEY, JSON.stringify(Array.from(read)));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_SEEN_EVENT));
  } catch {}
}

export function markReleaseSeen(version = APP_VERSION) {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {}
  markReleasesRead([version]);
}

export function openReleaseNotes(version = APP_VERSION) {
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_OPEN_EVENT, { detail: { version } }));
  } catch {}
}

export function formatReleaseDate(iso) {
  try {
    return new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}
