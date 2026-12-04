/**
 * Misura TMDB dello sfondo grande della home. La stessa regola è ripetuta nello script di
 * public/index.html che anticipa il download: se cambiano, l'immagine si scarica due volte.
 * TMDB offre w1280 oppure l'originale (spesso 3840 px, 0,5–1 MB): l'originale serve solo
 * quando lo schermo è più largo di 1440 pixel fisici (come tmdbSrcSet nella scheda).
 */
export function heroBackdropSize(): "w1280" | "original" {
  if (typeof window === "undefined") return "w1280";
  const px = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2);
  return px > 1440 ? "original" : "w1280";
}
