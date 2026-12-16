// @ts-nocheck
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { MEDIA_TYPE } from "src/types/Common";
import { getCDNImageUrl } from "src/config/cdnMapping";

export const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/original";
export const MEDIA_ASSET_QUALITY_VERSION = "official-artwork-v15-tmdb";
export const DAILY_ARTWORK_REFRESH_MS = 24 * 60 * 60 * 1000;

const ARTWORK_PROXY_PATH = "/api/public/artwork-proxy";
const SC_CDN_HOSTS = new Set<string>();

export function browserSafeArtworkUrl(value: any) {
  const text = String(value || "").trim();
  if (!text) return null;
  if (text.startsWith(`${ARTWORK_PROXY_PATH}?`)) return text;
  if (text.startsWith("data:") || text.startsWith("blob:")) return text;
  if (!/^https?:\/\//i.test(text)) return text.startsWith("/") ? text : null;
  try {
    const parsed = new URL(text);
    if (SC_CDN_HOSTS.has(parsed.hostname.toLowerCase())) {
      return `${ARTWORK_PROXY_PATH}?url=${encodeURIComponent(text)}`;
    }
  } catch {
    return null;
  }
  return text;
}

export function mediaTypeSlug(mediaType: any, item?: any) {
  return mediaType === MEDIA_TYPE.Tv || mediaType === "tv" || item?.type === "tv" || item?.media_type === "tv"
    ? "tv"
    : "movie";
}

function rawArtwork(value: any) {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value?.url === "string") return value.url;
  if (typeof value?.artwork?.url === "string") return value.artwork.url;
  return null;
}

export function nonTmdbImageUrl(value: any) {
  const raw = rawArtwork(value);
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.startsWith(`${ARTWORK_PROXY_PATH}?`)) return text;
  if (text.startsWith("data:") || text.startsWith("blob:")) return text;
  if (!/^https?:\/\//i.test(text)) return null;
  if (/^https?:\/\/image\.tmdb\.org\//i.test(text)) return null;
  return browserSafeArtworkUrl(text);
}

export function tmdbImageUrl(value: any, size = "original") {
  const raw = rawArtwork(value);
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.startsWith("/")) return `https://image.tmdb.org/t/p/${size}${text}`;
  if (/^https?:\/\/image\.tmdb\.org\//i.test(text)) return text;
  return null;
}

function firstNonTmdbArtwork(...values: any[]) {
  for (const value of values) {
    const resolved = nonTmdbImageUrl(value);
    if (resolved) return resolved;
  }
  return null;
}

function firstTmdbArtwork(...values: any[]) {
  for (const value of values) {
    const resolved = tmdbImageUrl(value, "w1280");
    if (resolved) return resolved;
  }
  return null;
}

function anyFallbackArtwork(value: any) {
  return nonTmdbImageUrl(value) || tmdbImageUrl(value, "w1280");
}

function normalizedIdentityTitle(value: any) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function hasGenericParentMatch(official: any) {
  const expected = normalizedIdentityTitle(official?.title);
  const provider = normalizedIdentityTitle(official?.sc_provider_name);
  if (!expected || !provider || expected === provider) return false;
  return expected.startsWith(`${provider} `) || provider.startsWith(`${expected} `);
}

export function isEmbeddedCardArtwork(value: any) {
  const url = firstNonTmdbArtwork(value);
  if (!url) return false;
  return (
    url.startsWith(`${ARTWORK_PROXY_PATH}?`) ||
    /cdn\.streamingcommunityz\.ninja\/images\//i.test(url) ||
    /cdn\.streamingunity\.win\/images\//i.test(url) ||
    /raw\.githubusercontent\.com\//i.test(url) ||
    /(?:^|\.)githubusercontent\.com\//i.test(url) ||
    /github\.com\/[^/]+\/[^/]+\/(?:raw|blob)\//i.test(url) ||
    /cdn\.jsdelivr\.net\/gh\//i.test(url)
  );
}

function fallbackSource(url: any, mapped: boolean) {
  if (mapped) return "streamingcommunity_mapping";
  const text = String(url || "");
  if (/^https?:\/\/image\.tmdb\.org\//i.test(text)) return "tmdb_fallback";
  if (text.startsWith(`${ARTWORK_PROXY_PATH}?`)) return "streamingcommunity_proxy";
  if (
    /raw\.githubusercontent\.com\//i.test(text) ||
    /(?:^|\.)githubusercontent\.com\//i.test(text) ||
    /github\.com\/[^/]+\/[^/]+\/(?:raw|blob)\//i.test(text) ||
    /cdn\.jsdelivr\.net\/gh\//i.test(text)
  ) {
    return "github_embedded";
  }
  return "saved_embedded";
}

export function buildMediaAssetFallback(item: any, mediaType: any) {
  const typeSlug = mediaTypeSlug(mediaType, item);
  const id = item?.id || item?.tmdbId || item?.tmdb_id;

  const mappedBackdrop = id ? browserSafeArtworkUrl(getCDNImageUrl(Number(id), "backdrop")) : null;
  const mappedPoster = id ? browserSafeArtworkUrl(getCDNImageUrl(Number(id), "poster")) : null;
  const mappedDetailBackdrop = id ? browserSafeArtworkUrl(getCDNImageUrl(Number(id), "detail_backdrop")) : null;

  const savedLandscape = firstNonTmdbArtwork(
    item?.netflix_artwork_url,
    item?.netflixArtworkUrl,
    item?.netflix_cover_url,
    item?.contextualArtwork?.artwork,
    item?.backdrop_path,
    item?.backdrop,
    item?.titled_backdrop_path,
    item?.titledBackdropPath,
    item?.artwork,
    item?.image,
    item?.cover_path,
    item?.cover,
    item?.image_url,
    item?.thumbnail_url
  );
  const savedPoster = firstNonTmdbArtwork(
    item?.netflix_ranked_artwork_url,
    item?.netflixRankedArtworkUrl,
    item?.poster_path,
    item?.poster,
    item?.cover_path,
    item?.cover,
    item?.image,
    item?.artwork
  );
  const savedLogo = firstNonTmdbArtwork(
    item?.netflix_logo_url,
    item?.logo_path,
    item?.logo,
    item?.title_logo_path,
    item?.titleLogoPath,
    item?.contextualArtwork?.logo
  );

  // TMDB is intentionally last. Existing StreamingCommunity/GitHub/custom
  // artwork always wins; TMDB only prevents a published title becoming blank.
  const tmdbBackdrop = firstTmdbArtwork(
    item?.backdrop_path,
    item?.backdrop,
    item?.titled_backdrop_path,
    item?.titledBackdropPath
  );
  const tmdbPoster = firstTmdbArtwork(
    item?.poster_path,
    item?.poster
  );

  const savedLandscapeEmbedded = !!(
    item?.backdrop_embedded_title_treatment ||
    item?.embedded_title_treatment ||
    item?.has_embedded_title_treatment ||
    isEmbeddedCardArtwork(savedLandscape)
  );

  const cardBackdrop = mappedBackdrop || savedLandscape || tmdbBackdrop || tmdbPoster || null;
  const cardPoster = mappedPoster || savedPoster || tmdbPoster || tmdbBackdrop || cardBackdrop || null;
  const cardBackdropEmbedded = !!(
    cardBackdrop &&
    (cardBackdrop === mappedBackdrop || cardBackdrop === savedLandscape) &&
    (cardBackdrop === mappedBackdrop || savedLandscapeEmbedded || isEmbeddedCardArtwork(cardBackdrop))
  );
  const cardPosterEmbedded = !!(
    cardPoster &&
    (cardPoster === mappedPoster || cardPoster === savedPoster) &&
    !/^https?:\/\/image\.tmdb\.org\//i.test(String(cardPoster))
  );
  const cardReady = !!cardBackdrop;
  const posterReady = !!cardPoster;

  return {
    tmdbId: id,
    type: typeSlug,
    title: item?.title || item?.name || "",
    backdrop_path: cardBackdrop,
    poster_path: cardPoster,
    titled_backdrop_path: cardBackdropEmbedded
      ? cardBackdrop
      : (anyFallbackArtwork(item?.titled_backdrop_path || item?.titledBackdropPath) || null),
    hero_backdrop_path: savedLandscape || mappedDetailBackdrop || mappedBackdrop || tmdbBackdrop || tmdbPoster || null,
    detail_backdrop_path: mappedDetailBackdrop || savedLandscape || mappedBackdrop || tmdbBackdrop || tmdbPoster || null,
    logo_path: savedLogo || null,
    backdrop_embedded_title_treatment: cardBackdropEmbedded,
    poster_embedded_title_treatment: cardPosterEmbedded,
    hero_embedded_title_treatment: !!(
      savedLandscape && (savedLandscapeEmbedded || isEmbeddedCardArtwork(savedLandscape))
    ),
    card_ready: cardReady,
    top10_ready: posterReady,
    landscape_card_ready: cardReady,
    poster_card_ready: posterReady,
    complete: !!(cardReady && posterReady),
    runtime: item?.runtime,
    number_of_seasons: item?.number_of_seasons,
    certification: item?.certification,
    image_quality: "max-native",
    image_source_policy: "streamingcommunity-first_v14-cors-proxy",
    backdrop_source: cardBackdrop
      ? fallbackSource(cardBackdrop, !!mappedBackdrop && cardBackdrop === mappedBackdrop)
      : null,
    poster_source: cardPoster
      ? fallbackSource(cardPoster, !!mappedPoster && cardPoster === mappedPoster)
      : null,
    mapped_backdrop: mappedBackdrop,
    mapped_poster: mappedPoster,
    mapped_detail_backdrop: mappedDetailBackdrop,
  };
}

export function mergeOfficialArtwork(fallback: any, official: any) {
  const officialLandscape = firstNonTmdbArtwork(official?.backdrop_url);
  const rawOfficialPoster = firstNonTmdbArtwork(official?.poster_url);
  const officialHero = firstNonTmdbArtwork(
    official?.hero_backdrop_url,
    official?.detail_backdrop_url,
    official?.backdrop_url
  );
  const rawOfficialLogo = firstNonTmdbArtwork(official?.logo_url);

  const officialPoster = rawOfficialPoster && rawOfficialPoster !== officialLandscape
    ? rawOfficialPoster
    : null;

  const rejectGenericParentLogo = hasGenericParentMatch(official);
  const officialLogo = rejectGenericParentLogo ? null : rawOfficialLogo;

  const officialLandscapeEmbedded = !!(
    officialLandscape && official?.backdrop_embedded_title_treatment
  );
  const officialPosterEmbedded = !!(
    officialPoster && official?.poster_embedded_title_treatment
  );
  const officialIsStreamingCommunity = !!(
    official?.backdrop_source === "streamingcommunity" ||
    official?.poster_source === "streamingcommunity"
  );

  const fallbackLandscape = fallback?.backdrop_embedded_title_treatment
    ? firstNonTmdbArtwork(fallback?.backdrop_path)
    : null;
  const rawFallbackPoster = fallback?.poster_embedded_title_treatment
    ? firstNonTmdbArtwork(fallback?.poster_path)
    : null;
  const fallbackPoster = rawFallbackPoster && rawFallbackPoster !== fallbackLandscape
    ? rawFallbackPoster
    : null;
  const fallbackLogo = firstNonTmdbArtwork(fallback?.logo_path);
  const fallbackAnyLandscape = anyFallbackArtwork(fallback?.backdrop_path);
  const fallbackAnyPoster = anyFallbackArtwork(fallback?.poster_path);

  const backdrop = officialIsStreamingCommunity && officialLandscapeEmbedded
    ? officialLandscape
    : (fallbackLandscape || (officialLandscapeEmbedded ? officialLandscape : null) || fallbackAnyLandscape || null);
  const poster = officialIsStreamingCommunity && officialPosterEmbedded
    ? officialPoster
    : (fallbackPoster || (officialPosterEmbedded ? officialPoster : null) || fallbackAnyPoster || null);
  const hero = officialHero || fallback?.hero_backdrop_path || backdrop || null;
  const logo = officialLogo || fallbackLogo || null;

  const usingFallbackBackdrop = !!fallbackAnyLandscape && backdrop === fallbackAnyLandscape;
  const usingFallbackPoster = !!fallbackAnyPoster && poster === fallbackAnyPoster;
  const usingOfficialLogo = !!officialLogo && logo === officialLogo;
  const backdropEmbedded = !!(
    backdrop &&
    ((fallbackLandscape && backdrop === fallbackLandscape) ||
      (officialLandscapeEmbedded && backdrop === officialLandscape))
  );
  const posterEmbedded = !!(
    poster &&
    ((fallbackPoster && poster === fallbackPoster) ||
      (officialPosterEmbedded && poster === officialPoster))
  );
  const cardReady = !!backdrop;
  const top10Ready = !!poster;

  return {
    ...fallback,
    title: official?.title || fallback?.title || "",
    backdrop_path: backdrop,
    titled_backdrop_path: backdropEmbedded
      ? backdrop
      : (anyFallbackArtwork(official?.titled_backdrop_url || official?.titled_backdrop_path)
        || fallback?.titled_backdrop_path || null),
    poster_path: poster,
    hero_backdrop_path: hero,
    detail_backdrop_path: firstNonTmdbArtwork(official?.detail_backdrop_url) || fallback?.detail_backdrop_path || hero,
    logo_path: logo,
    netflix_logo_url: usingOfficialLogo && official?.logo_source === "netflix" ? officialLogo : null,
    official_artwork_source:
      official?.backdrop_source || official?.poster_source || official?.hero_backdrop_source || null,
    backdrop_source: usingFallbackBackdrop
      ? (fallback?.backdrop_source || "tmdb_fallback")
      : (official?.backdrop_source || null),
    poster_source: usingFallbackPoster
      ? (fallback?.poster_source || "tmdb_fallback")
      : (poster ? (official?.poster_source || null) : null),
    hero_backdrop_source: official?.hero_backdrop_source || fallback?.backdrop_source || null,
    logo_source: usingOfficialLogo
      ? (official?.logo_source || null)
      : (fallbackLogo ? (fallback?.logo_source || "saved_non_tmdb") : null),
    logo_locale: usingOfficialLogo ? (official?.logo_locale || null) : null,
    backdrop_locale: usingFallbackBackdrop ? null : (official?.backdrop_locale || null),
    poster_locale: usingFallbackPoster ? null : (poster ? (official?.poster_locale || null) : null),
    hero_backdrop_locale: official?.hero_backdrop_locale || null,
    backdrop_embedded_title_treatment: backdropEmbedded,
    poster_embedded_title_treatment: posterEmbedded,
    hero_embedded_title_treatment: officialHero
      ? !!official?.hero_embedded_title_treatment
      : !!fallback?.hero_embedded_title_treatment,
    embedded_title_treatment: backdropEmbedded,
    card_ready: cardReady,
    top10_ready: top10Ready,
    landscape_card_ready: cardReady,
    poster_card_ready: top10Ready,
    complete: !!(cardReady && top10Ready),
    image_quality: "max-native",
    image_source_policy: "streamingcommunity-first_v14-cors-proxy",
    upscaled: false,
    sc_cover_imported: !!official?.sc_cover_imported,
    sc_provider_id: official?.sc_provider_id || null,
    sc_provider_name: official?.sc_provider_name || null,
    sc_confidence: official?.sc_confidence ?? null,
    logo_identity_rejected: rejectGenericParentLogo,
    official_version: official?.version || MEDIA_ASSET_QUALITY_VERSION,
  };
}

function embeddedArtwork(item: any) {
  const raw = item?.__artwork;
  if (!raw || typeof raw !== "object" || raw?.active === false) return null;
  return raw?.active ? raw : null;
}

export default function useAutomaticMediaAssets(
  item: any,
  mediaType: any,
  enabled = true
) {
  const typeSlug = mediaTypeSlug(mediaType, item);
  const id = item?.id || item?.tmdbId || item?.tmdb_id;
  const fallback = useMemo(
    () => buildMediaAssetFallback(item, mediaType),
    [item, mediaType]
  );
  const embedded = useMemo(() => embeddedArtwork(item), [item?.__artwork]);
  const immediate = useMemo(
    () => embedded ? mergeOfficialArtwork(fallback, embedded) : fallback,
    [fallback, embedded]
  );

  const query = useQuery({
    queryKey: ["media-assets", MEDIA_ASSET_QUALITY_VERSION, typeSlug, id],
    queryFn: async ({ signal }: any) => {
      if (!id) return immediate;
      const response = await fetch(`/api/public/official-artwork/${typeSlug}/${id}`, {
        signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const official = response.ok ? await response.json() : {};
      return mergeOfficialArtwork(immediate, official);
    },
    enabled: !!id && !!enabled && !embedded,
    placeholderData: immediate,
    staleTime: DAILY_ARTWORK_REFRESH_MS,
    gcTime: DAILY_ARTWORK_REFRESH_MS * 7,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: 1,
  });

  return { ...immediate, ...(query.data || {}) };
}
