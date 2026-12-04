// @ts-nocheck
/** Immagini sempre alla risoluzione migliore disponibile. */

/** Porta un'immagine TMDB (w300, w780, w1280...) alla versione originale. */
export function hiResTmdb(url) {
  const text = String(url || "").trim();
  if (!text) return "";
  return text.replace(new RegExp("(image[.]tmdb[.]org/t/p/)(?:w[0-9]+|h[0-9]+)/", "i"), "$1original/");
}

/** Copertina YouTube in alta risoluzione (1280x720), con riserva a 480x360. */
export function youTubeThumb(key) {
  return {
    src: "https://i.ytimg.com/vi/" + key + "/maxresdefault.jpg",
    fallback: "https://i.ytimg.com/vi/" + key + "/hqdefault.jpg",
  };
}

/**
 * Gestori per <img> con riserva: YouTube risponde 120x90 (segnaposto grigio)
 * quando la versione maxres non esiste, quindi si passa alla riserva.
 */
export function fallbackHandlers(fallback) {
  const swap = (img) => {
    if (!fallback || img.dataset.fallback === "1") return;
    img.dataset.fallback = "1";
    img.src = fallback;
  };
  return {
    onLoad: (event) => {
      const img = event.currentTarget;
      if (img.naturalWidth && img.naturalWidth <= 120) swap(img);
    },
    onError: (event) => swap(event.currentTarget),
  };
}

/** srcset per gli sfondi TMDB: il browser scarica la misura giusta per lo schermo. */
export function tmdbSrcSet(url) {
  const match = new RegExp("^(https://image[.]tmdb[.]org/t/p/)(?:w[0-9]+|original)(/.+)$", "i").exec(String(url || ""));
  if (!match) return undefined;
  // w1280 dichiarata 1440w: fino a 1440 pixel fisici l'ingrandimento del 12% non si vede su uno sfondo
  // sotto sfumature, mentre l'originale (spesso 3840 px) pesa 1–2 MB.
  return [["w780", 780], ["w1280", 1440], ["original", 3840]]
    .map(([size, width]) => match[1] + size + match[2] + " " + width + "w")
    .join(", ");
}

/** srcset per i loghi TMDB (mostrati al massimo a ~520 px): w500 sugli schermi normali, l'originale sui retina. */
export function tmdbLogoSrcSet(url) {
  const match = new RegExp("^(https://image[.]tmdb[.]org/t/p/)(?:w[0-9]+|original)(/.+)$", "i").exec(String(url || ""));
  if (!match) return undefined;
  return match[1] + "w500" + match[2] + " 500w, " + match[1] + "original" + match[2] + " 1200w";
}
