/**
 * Misura TMDB della copertina hero: originale (fino a 4K) su desktop, w1280
 * sul telefono. La stessa regola è ripetuta nello script di public/index.html
 * che anticipa il download: se cambiano, l'immagine si scarica due volte.
 */
export function heroBackdropSize(): "w1280" | "original" {
  if (typeof window === "undefined") return "original";
  // Copertina hero a massima risoluzione TMDB: originale (fino a 4K) su
  // desktop, w1280 sul telefono (copre larghezza x densita della card).
  return window.innerWidth < 900 ? "w1280" : "original";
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
 * Immagini della home da scaricare in anticipo, con gli stessi indirizzi che poi usa
 * HeroSection: copertina orizzontale con logo incorporato (titled backdrop) se esiste,
 * altrimenti backdrop/poster, più l'asset logo ufficiale w500. Il logo serve
 * subito con backdrop pulito e quando il trailer copre la copertina titolata;
 * prima tornava sempre null, quindi non veniva mai anticipato.
 * Prima tre punti diversi anticipavano l'originale (fino a 1,6 MB) anche sui telefoni, che non lo mostrano.
 */
export function heroWarmUrls(hero: any): { image: string | null; logo: string | null } {
  if (!hero || typeof window === "undefined") return { image: null, logo: null };
  const assets = hero.assets || {};
  const logo = hero.customTitle
    ? null
    : tmdbUrl(
        assets.logo_path ||
          assets.logo_url ||
          assets.fallback_logo_path ||
          hero.logo_path ||
          hero.logoUrl ||
          hero.logo_url ||
          hero.detail?.logo_path ||
          hero.detail?.logo_url ||
          hero.detail?.netflix_logo_url,
        "w500",
        true
      );
  const titled = assets.titled_backdrop_path || hero.detail?.titled_backdrop_path;
  if (titled) return { image: tmdbUrl(titled, heroBackdropSize(), true), logo };
  if (window.innerWidth < 900) {
    const poster = tmdbUrl(hero.hero_poster_path || assets.poster_path || hero.detail?.poster_path, "w500", false);
    if (poster) return { image: poster, logo };
  }
  const backdrop = hero.customBackdrop || assets.hero_backdrop_path || assets.backdrop_path || assets.detail_backdrop_path || hero.detail?.backdrop_path;
  return { image: tmdbUrl(backdrop, heroBackdropSize(), true), logo };
}
