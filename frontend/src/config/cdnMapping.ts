// @ts-nocheck
/**
 * Mappatura statica TMDB -> immagini esterne: non piu' usata, le copertine
 * arrivano da TMDB. Le funzioni restano per compatibilita'.
 */

export const CDN_BASE_URL = "";

export interface CDNImageMapping {
  poster: string;
  backdrop: string;
  detail_backdrop: string;
}

export const cdnImageMapping: Record<number, CDNImageMapping> = {};

export function getCDNImageUrl(tmdbId: number, type: "poster" | "backdrop" | "detail_backdrop"): string | null {
  const mapping = cdnImageMapping[tmdbId];
  if (!mapping) return null;
  
  const imageId = mapping[type];
  if (!imageId) return null;
  
  return CDN_BASE_URL + imageId + ".webp";
}

export function hasCDNMapping(tmdbId: number): boolean {
  return tmdbId in cdnImageMapping;
}

export function getImageUrl(
  tmdbId: number,
  type: "poster" | "backdrop" | "detail_backdrop",
  fallbackPath: string | null,
  fallbackBaseUrl: string = "https://image.tmdb.org/t/p/",
  fallbackSize: string = "w500"
): string {
  const cdnUrl = getCDNImageUrl(tmdbId, type);
  if (cdnUrl) {
    return cdnUrl;
  }
  
  if (fallbackPath) {
    return fallbackBaseUrl + fallbackSize + fallbackPath;
  }
  
  return "/placeholder.jpg";
}
