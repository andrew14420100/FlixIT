/**
 * Misura TMDB dello sfondo grande della home. La stessa regola è ripetuta nello script di
 * public/index.html che anticipa il download: se cambiano, l'immagine si scarica due volte.
 * TMDB offre w780, w1280 oppure l'originale (spesso 3840 px, 0,5–1 MB): si sceglie la più piccola
 * che copre la larghezza in pixel fisici (con densità fino a 2); w1280 vale fino a 1440 px, come
 * tmdbSrcSet nella scheda.
 */
export function heroBackdropSize(): "w780" | "w1280" | "original" {
  if (typeof window === "undefined") return "w1280";
  const px = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2);
  return px <= 800 ? "w780" : px <= 1440 ? "w1280" : "original";
}

/** Porta un indirizzo TMDB già completo (per esempio lo sfondo scelto in Admin) alla misura indicata. */
export function resizeTmdb(url: string | null | undefined, size: string): string | null {
  if (!url) return null;
  return String(url).replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)\//i, "$1" + size + "/");
}
