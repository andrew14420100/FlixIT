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

function tmdbUrl(value: any, size: string, resizeFull: boolean): string | null {
  const raw = typeof value === "string" ? value : typeof value?.url === "string" ? value.url : "";
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return resizeFull ? resizeTmdb(text, size) : text;
  if (/^\/(?:api|assets|static|uploads|media|images|avatars)\//i.test(text)) return text;
  if (text.startsWith("/")) return "https://image.tmdb.org/t/p/" + size + text;
  return null;
}

/**
 * Immagini della copertina della home da scaricare in anticipo, con gli stessi indirizzi che poi usa
 * HeroSection: sul telefono la locandina w500, altrove lo sfondo della misura giusta; il logo w500.
 * Prima tre punti diversi anticipavano l'originale (fino a 1,6 MB) anche sui telefoni, che non lo mostrano.
 */
export function heroWarmUrls(hero: any): { image: string | null; logo: string | null } {
  if (!hero || typeof window === "undefined") return { image: null, logo: null };
  const assets = hero.assets || {};
  const logo = tmdbUrl(assets.logo_path || assets.logo_url, "w500", false);
  if (window.innerWidth < 900) {
    const poster = tmdbUrl(hero.hero_poster_path || assets.poster_path || hero.detail?.poster_path, "w500", false);
    if (poster) return { image: poster, logo };
  }
  const backdrop = hero.customBackdrop || assets.hero_backdrop_path || assets.backdrop_path || assets.detail_backdrop_path || assets.titled_backdrop_path || hero.detail?.backdrop_path;
  return { image: tmdbUrl(backdrop, heroBackdropSize(), true), logo };
}
