// @ts-nocheck
/**
 * Voce di navigazione attiva per una route: UNA sola, sempre.
 * Usato da header desktop, menu burger e barra in basso mobile, così le tre
 * superfici non possono mostrare due stati attivi diversi (o nessuno sulle
 * route principali: scheda dettaglio, piattaforme, pagine Premium /p/...).
 *
 * Priorità: corrispondenza esatta > alias noto della sezione > prefisso
 * più lungo. Gli alias valgono solo se il menu non ha già una voce propria
 * per quella destinazione (es. una voce «Piattaforme» vince su Catalogo).
 */

export function normalizeNavPath(path) {
  const raw = String(path || "/").split(/[?#]/)[0].trim().toLowerCase();
  if (!raw || raw === "/") return "/";
  return raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
}

/** Route che appartengono a una sezione anche se l'URL non inizia col suo path. */
const SECTION_ALIASES = {
  "/": ["/browse", "/browse/latest", "/browse/trending"],
  "/premium": [],
  // Film/Serie TV non sono più voci di menu: le loro pagine (che restano)
  // e i generi appartengono al Catalogo, così una voce resta attiva.
  "/archivio": ["/archivio-locale", "/piattaforme", "/film", "/cinema", "/serie-tv", "/serie", "/browse/genre/movie", "/browse/genre/tv"],
  "/piattaforme": [],
};

/** Prefissi di route che appartengono a una sezione (schede, sottopagine). */
const SECTION_PREFIXES = {
  "/premium": ["/p/"],
  "/archivio": ["/piattaforma/", "/browse/movie/", "/browse/tv/"],
  "/piattaforme": ["/piattaforma/"],
};

function itemPath(item) {
  return normalizeNavPath(item?.path || item?.link || "/");
}

/**
 * Indice della voce attiva in `items` per `pathname`, oppure -1 se la route
 * non appartiene a nessuna sezione del menu (account, privacy, lista...).
 */
export function activeNavIndex(items, pathname) {
  const list = Array.isArray(items) ? items : [];
  const path = normalizeNavPath(pathname);
  const paths = list.map(itemPath);

  // 1) Esatta (la prima, se il menu API contenesse duplicati).
  const exact = paths.indexOf(path);
  if (exact >= 0) return exact;

  // 2) Alias noti della sezione.
  for (let i = 0; i < list.length; i += 1) {
    if ((SECTION_ALIASES[paths[i]] || []).includes(path)) return i;
  }

  // 3) Prefissi noti: vince la sezione più specifica (una voce Piattaforme
  //    batte Catalogo su /piattaforma/... anche se sta dopo nel menu).
  let prefixBest = -1;
  paths.forEach((target, i) => {
    const hit = (SECTION_PREFIXES[target] || []).some((prefix) => path.startsWith(prefix));
    if (hit && (prefixBest < 0 || target.length > paths[prefixBest].length)) prefixBest = i;
  });
  if (prefixBest >= 0) return prefixBest;

  // 4) Sottopagina generica: prefisso più lungo, con confine di segmento
  //    (/archivio-locale non è sottopagina di /archivio per semplice prefisso
  //    testuale, /premium/success lo è di /premium).
  let best = -1;
  let bestLength = 0;
  paths.forEach((target, i) => {
    if (target !== "/" && path.startsWith(target + "/") && target.length > bestLength) {
      best = i;
      bestLength = target.length;
    }
  });
  return best;
}

/**
 * Ordine mobile (barra in basso e burger): contenuti prima, poi l'azione
 * «Richiedi un titolo», Premium per ultimo. Così «Richiedi» sta tra le voci
 * principali visibili senza scorrere, anche se il menu salvato/API la mette
 * in fondo. Le voci sconosciute restano, dopo quelle principali, nell'ordine
 * originale. `shortLabel` è l'etichetta compatta della barra in basso
 * (l'etichetta intera resta per aria-label e burger).
 */
const MOBILE_NAV_ORDER = ["/", "/archivio", "/richiedi-un-titolo", "/premium"];
const MOBILE_SHORT_LABELS = {
  "/richiedi-un-titolo": "Richiedi",
};
/** Voci tolte dal menu: filtrate anche qui, se un menu vecchio le contiene. */
const REMOVED_NAV_PATHS = ["/film", "/cinema", "/serie-tv", "/serie"];

export function mobileNavItems(items) {
  const list = (Array.isArray(items) ? items : []).filter(
    (item) => item && item.active !== false && item.visible !== false && !REMOVED_NAV_PATHS.includes(itemPath(item))
  );
  const rank = (item) => {
    const index = MOBILE_NAV_ORDER.indexOf(itemPath(item));
    return index >= 0 ? index : MOBILE_NAV_ORDER.length;
  };
  return list
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map(({ item }) => ({
      ...item,
      shortLabel: MOBILE_SHORT_LABELS[itemPath(item)] || item.name || item.label || "",
    }));
}

/** Route con hero a tutto schermo sotto l'header: lì in cima resta trasparente. */
export function isHeroRoute(pathname) {
  const path = normalizeNavPath(pathname);
  return (
    path === "/" ||
    path === "/film" ||
    path === "/serie-tv" ||
    path === "/serie" ||
    path === "/cinema" ||
    path === "/premium" ||
    path.startsWith("/browse") ||
    path.startsWith("/p/") ||
    path.startsWith("/genre/")
  );
}
