// @ts-nocheck
/**
 * Dove Guardarlo Detail Page v2 - data layer.
 * Priority: cached Home visual seed -> Italian detail -> verified SC title logo
 * -> artwork/media assets -> direct image fallback -> account progress -> trailer.
 */
import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useGetAppendedVideosQuery, useGetTVSeasonDetailsQuery } from "src/store/slices/discover";
import { MEDIA_TYPE } from "src/types/Common";
import { API_ENDPOINT_URL } from "src/constant";
import useAutomaticMediaAssets from "src/hooks/useAutomaticMediaAssets";
import useResolvedTrailer from "src/hooks/useResolvedTrailer";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import { API_URL, artUrl, directTrailerUrl, formatCertification, yearFrom } from "./detailUtils";
import { tmdbLogoSrcSet, tmdbSrcSet } from "./imageQuality";

// Immagini già anticipate in questa sessione: tornando sulla stessa scheda non si creano altri <img>.
const WARMED = new Set<string>();

const EMPTY = [];
const TMDB_ORIGINAL_IMAGE_BASE = "https://image.tmdb.org/t/p/original";
const TMDB_EPISODE_IMAGE_BASE = "https://image.tmdb.org/t/p/w780";
const DETAIL_CACHE_PREFIX = "flixit:detail:v1:";
const DETAIL_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const HOME_CACHE_KEY = "flix-home-bootstrap-v8-sc-logo-home-fixes";

function detailCacheKey(typeSlug: string, mediaId: number) {
  return `${DETAIL_CACHE_PREFIX}${typeSlug}:${mediaId}`;
}

function readDetailCache(typeSlug: string, mediaId: number) {
  if (typeof window === "undefined" || !mediaId) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(detailCacheKey(typeSlug, mediaId)) || "null");
    if (!parsed?.data || !parsed?.savedAt) return null;
    if (Date.now() - Number(parsed.savedAt) > DETAIL_CACHE_MAX_AGE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeDetailCache(typeSlug: string, mediaId: number, data: any) {
  if (typeof window === "undefined" || !mediaId || !data) return;
  try {
    localStorage.setItem(
      detailCacheKey(typeSlug, mediaId),
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {}
}

function itemId(value: any) {
  try {
    return Number(value?.tmdbId || value?.tmdb_id || value?.contentId || value?.id || 0);
  } catch {
    return 0;
  }
}

function itemType(value: any) {
  const raw = String(value?.type || value?.media_type || value?.mediaType || "").toLowerCase();
  return raw === "tv" ? "tv" : "movie";
}

function isStreamingCommunityLogo(source: any) {
  const value = String(source || "").trim().toLowerCase();
  return !!value;
}

function visualSeedFromItem(item: any, typeSlug: string, mediaId: number) {
  if (!item || itemId(item) !== Number(mediaId) || itemType(item) !== typeSlug) return null;
  const detail = item?.detail && typeof item.detail === "object" ? item.detail : item;
  const artwork = item?.__artwork && typeof item.__artwork === "object" ? item.__artwork : {};
  const assets = item?.assets && typeof item.assets === "object" ? item.assets : {};

  const verifiedArtworkLogo = artwork?.logo_verified !== false && isStreamingCommunityLogo(artwork?.logo_source)
    ? artwork?.logo_url
    : null;
  const assetLogo = isStreamingCommunityLogo(assets?.logo_source)
    ? (assets?.logo_path || assets?.logo_url)
    : null;

  return {
    detail,
    backdrop:
      item?.customBackdrop ||
      artwork?.detail_backdrop_url ||
      artwork?.hero_backdrop_url ||
      artwork?.backdrop_url ||
      assets?.detail_backdrop_path ||
      assets?.hero_backdrop_path ||
      assets?.backdrop_path ||
      detail?.backdrop_path ||
      null,
    fallbackBackdrop:
      detail?.backdrop_path || assets?.backdrop_path || detail?.poster_path || null,
    logo: verifiedArtworkLogo || assetLogo || null,
    logoSource: verifiedArtworkLogo || assetLogo ? "streamingcommunity" : null,
  };
}

function readHomeVisualSeed(typeSlug: string, mediaId: number) {
  if (typeof window === "undefined" || !mediaId) return null;

  try {
    const liveHero = (window as any).__flixitHomeHero;
    const seed = visualSeedFromItem(liveHero, typeSlug, mediaId);
    if (seed) return seed;
  } catch {}

  try {
    const cached = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || "null")?.data;
    if (!cached) return null;

    const heroSeed = visualSeedFromItem(cached?.hero, typeSlug, mediaId);
    if (heroSeed) return heroSeed;

    for (const row of cached?.rows || []) {
      for (const item of row?.items || []) {
        const seed = visualSeedFromItem(item, typeSlug, mediaId);
        if (seed) return seed;
      }
    }
  } catch {}
  return null;
}

function tmdbOriginalArtUrl(value: any) {
  const raw = typeof value === "string" ? value : value?.url;
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^https?:\/\/image\.tmdb\.org\//i.test(text)) return text;
  if (text.startsWith("/")) return `${TMDB_ORIGINAL_IMAGE_BASE}${text}`;
  return null;
}

function tmdbEpisodeStillUrl(value: any) {
  const raw = typeof value === "string" ? value : value?.url;
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text;
  if (text.startsWith("/")) return `${TMDB_EPISODE_IMAGE_BASE}${text}`;
  return null;
}

function uniqueUrls(values: any[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  values.forEach((value) => {
    const text = String(value || "").trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    result.push(text);
  });
  return result;
}

export default function useDetailData(typeSlug: string, mediaId: number) {
  const isTV = typeSlug === "tv";
  const type = isTV ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie;
  const cachedDetail = useMemo(() => readDetailCache(typeSlug, mediaId), [typeSlug, mediaId]);
  const homeSeed = useMemo(() => readHomeVisualSeed(typeSlug, mediaId), [typeSlug, mediaId]);

  const detailQuery = useGetAppendedVideosQuery({ mediaType: type, id: mediaId }, { skip: !mediaId });
  const detail = detailQuery.currentData || cachedDetail || homeSeed?.detail || null;
  const detailError = !!detailQuery.isError && !detail;

  useEffect(() => {
    if (detailQuery.currentData) writeDetailCache(typeSlug, mediaId, detailQuery.currentData);
  }, [detailQuery.currentData, typeSlug, mediaId]);

  const englishFallback = useQuery({
    queryKey: ["dp-detail-en-fallback", typeSlug, mediaId],
    queryFn: async ({ signal }) => {
      const response = await fetch(
        `${API_ENDPOINT_URL}/${typeSlug}/${mediaId}?language=en-US`,
        { signal, headers: { Accept: "application/json" } }
      );
      return response.ok ? response.json() : {};
    },
    enabled: !!mediaId && !!detail && !String(detail?.overview || "").trim(),
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 7 * 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const assetItem = useMemo(
    () => ({ id: mediaId, type: typeSlug, title: detail?.title || detail?.name || "" }),
    [mediaId, typeSlug, detail?.title, detail?.name]
  );
  const assets = useAutomaticMediaAssets(assetItem, type, !!mediaId);

  const officialArtwork = useQuery({
    queryKey: ["dp-sc-logo-only-v4-verified", typeSlug, mediaId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_URL}/api/public/official-artwork/${typeSlug}/${mediaId}`, {
        signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      return response.ok ? response.json() : {};
    },
    enabled: !!mediaId,
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const mediaAssets = useQuery({
    queryKey: ["dp-media-assets-v3-logo", typeSlug, mediaId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_URL}/api/public/media-assets/${typeSlug}/${mediaId}`, {
        signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      return response.ok ? response.json() : {};
    },
    enabled: !!mediaId,
    staleTime: 6 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const officialScLogo = isStreamingCommunityLogo(officialArtwork.data?.logo_source)
    ? artUrl(officialArtwork.data?.logo_url)
    : null;
  const seededScLogo = isStreamingCommunityLogo(homeSeed?.logoSource)
    ? artUrl(homeSeed?.logo)
    : null;
  const automaticScLogo = isStreamingCommunityLogo(assets?.logo_source)
    ? artUrl(assets?.logo_path)
    : null;
  const existingLogoUrl = officialScLogo || seededScLogo || automaticScLogo || null;

  const preferredBackdropUrls = useMemo(
    () => uniqueUrls([
      artUrl(homeSeed?.backdrop),
      artUrl(homeSeed?.fallbackBackdrop),
      artUrl(officialArtwork.data?.detail_backdrop_url),
      artUrl(officialArtwork.data?.hero_backdrop_url),
      artUrl(officialArtwork.data?.backdrop_url),
      artUrl(assets?.detail_backdrop_path),
      artUrl(assets?.hero_backdrop_path),
      artUrl(assets?.backdrop_path),
      artUrl(mediaAssets.data?.detail_backdrop_url, mediaAssets.data?.detail_backdrop_path),
      artUrl(mediaAssets.data?.hero_backdrop_url, mediaAssets.data?.hero_backdrop_path),
      artUrl(mediaAssets.data?.backdrop_url, mediaAssets.data?.backdrop_path),
      tmdbOriginalArtUrl(detail?.backdrop_path),
      tmdbOriginalArtUrl(englishFallback.data?.backdrop_path),
      tmdbOriginalArtUrl(detail?.poster_path),
      tmdbOriginalArtUrl(englishFallback.data?.poster_path),
    ]),
    [
      typeSlug,
      mediaId,
      homeSeed?.backdrop,
      homeSeed?.fallbackBackdrop,
      officialArtwork.data?.detail_backdrop_url,
      officialArtwork.data?.hero_backdrop_url,
      officialArtwork.data?.backdrop_url,
      assets?.detail_backdrop_path,
      assets?.hero_backdrop_path,
      assets?.backdrop_path,
      mediaAssets.data?.detail_backdrop_url,
      mediaAssets.data?.detail_backdrop_path,
      mediaAssets.data?.hero_backdrop_url,
      mediaAssets.data?.hero_backdrop_path,
      mediaAssets.data?.backdrop_url,
      mediaAssets.data?.backdrop_path,
      detail?.backdrop_path,
      detail?.poster_path,
      englishFallback.data?.backdrop_path,
      englishFallback.data?.poster_path,
    ]
  );

  // Once a backdrop exists for a title, keep that candidate list stable. Async
  // artwork responses may enrich the page, but must not blank/swap the Hero that
  // was already visible to the user.
  const stableBackdropRef = useRef({ key: "", urls: [] as string[] });
  const visualKey = `${typeSlug}:${mediaId}`;
  if (stableBackdropRef.current.key !== visualKey) {
    stableBackdropRef.current = { key: visualKey, urls: [] };
  }
  if (!stableBackdropRef.current.urls.length && preferredBackdropUrls.length) {
    stableBackdropRef.current = { key: visualKey, urls: preferredBackdropUrls };
  }
  const backdropUrls = stableBackdropRef.current.urls.length
    ? stableBackdropRef.current.urls
    : preferredBackdropUrls;

  useEffect(() => {
    if (typeof Image === "undefined") return;
    // Anticipo con gli stessi srcset/sizes della copertina (CinematicHero): senza, si scaricava
    // l'originale (1,7 MB) oltre alla misura scelta dalla pagina.
    [
      { src: backdropUrls[0], srcset: tmdbSrcSet(backdropUrls[0]), sizes: "100vw" },
      { src: existingLogoUrl, srcset: tmdbLogoSrcSet(existingLogoUrl), sizes: "(max-width: 700px) 70vw, 520px" },
    ].filter((item) => item.src && !WARMED.has(String(item.src))).forEach((item, index) => {
      WARMED.add(String(item.src));
      if (WARMED.size > 200) WARMED.clear();
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = index === 0 ? "high" : "auto";
      if (item.srcset) {
        image.sizes = item.sizes;
        image.srcset = item.srcset;
      }
      image.src = String(item.src);
    });
  }, [visualKey, backdropUrls[0], existingLogoUrl]);

  const { items: continueWatchingItems } = useContinueWatching();
  const progressItem = useMemo(
    () =>
      (continueWatchingItems || []).find(
        (item) => Number(item?.tmdb_id) === mediaId && (item?.media_type || "movie") === typeSlug
      ) || null,
    [continueWatchingItems, mediaId, typeSlug]
  );
  const hasRealProgress = !!progressItem
    && Number(progressItem?.progress || 0) > 0
    && Number(progressItem?.duration || 0) > 0;

  const season = isTV && progressItem ? Math.max(1, Number(progressItem?.season || 1)) : 1;
  const episode = isTV && progressItem ? Math.max(1, Number(progressItem?.episode || 1)) : 1;

  const seasonDetails = useGetTVSeasonDetailsQuery(
    { seriesId: mediaId, seasonNumber: season },
    { skip: !isTV || !mediaId }
  );
  const episodeInfo = useMemo(
    () => (seasonDetails.currentData?.episodes || EMPTY).find((item) => Number(item?.episode_number) === episode) || null,
    [seasonDetails.currentData, episode]
  );

  const duration = hasRealProgress ? Number(progressItem?.duration || 0) : 0;
  const progressSeconds = hasRealProgress ? Number(progressItem?.progress || 0) : 0;
  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (progressSeconds / duration) * 100)) : 0;
  const remainingSeconds = duration > 0 ? Math.max(0, duration - progressSeconds) : 0;

  const generated = useQuery({
    queryKey: ["generated-trailer", typeSlug, mediaId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_URL}/api/public/generated-trailer/${typeSlug}/${mediaId}`, { signal });
      return response.ok ? response.json() : null;
    },
    enabled: !!mediaId,
    staleTime: 30_000,
    refetchInterval: (query) => query.state.data?.pending ? 15_000 : false,
  });
  const generatedUrl = directTrailerUrl(generated.data?.url);
  const trailer = useResolvedTrailer(type, mediaId, !!mediaId && !generatedUrl);

  const trailerItems = useMemo(() => {
    if (generatedUrl) return [{ url: generatedUrl, label: "Trailer del contenuto", source: "generated" }];
    const url = directTrailerUrl(trailer.url);
    if (!url) return [];
    const source = String(
      trailer.data?.selected?.source ||
      trailer.data?.candidate?.source ||
      trailer.data?.source ||
      trailer.source ||
      "direct"
    ).toLowerCase();
    return [{ url, label: "Trailer ufficiale in italiano", source }];
  }, [generatedUrl, trailer.data, trailer.url, trailer.source]);

  const genres = useMemo(() => (detail?.genres || EMPTY).map((genre) => genre?.name).filter(Boolean), [detail?.genres]);
  const primaryGenreId = Number(detail?.genres?.[0]?.id || 0);
  const certification = formatCertification(mediaAssets.data?.certification || detail?.certification);
  const seasonsCount = Number(detail?.number_of_seasons || mediaAssets.data?.number_of_seasons || 0);
  const runtimeMinutes = Number(
    detail?.runtime || mediaAssets.data?.runtime || (Array.isArray(detail?.episode_run_time) ? detail.episode_run_time[0] : 0) || 0
  );

  const overview = String(detail?.overview || englishFallback.data?.overview || "").trim();
  const episodeStillUrl = isTV && progressItem
    ? tmdbEpisodeStillUrl(
        progressItem?.episode_still_path ||
        progressItem?.still_path ||
        episodeInfo?.still_path
      )
    : null;

  return {
    isTV,
    type,
    detail,
    detailError,
    title: detail?.title || detail?.name || englishFallback.data?.title || englishFallback.data?.name || assets?.title || "",
    overview,
    overviewLocale: String(detail?.overview || "").trim() ? "it" : overview ? "en" : null,
    year: yearFrom(detail) || String(mediaAssets.data?.release_date || "").slice(0, 4),
    genres,
    primaryGenreId,
    certification,
    seasonsCount,
    runtimeMinutes,
    logoUrl: existingLogoUrl,
    logoPending: !existingLogoUrl && !!officialArtwork.isLoading,
    backdropUrl: backdropUrls[0] || null,
    backdropUrls,
    trailerUrl: generatedUrl || trailer.url || null,
    // Trailer ufficiale YouTube indicato da TMDB: si usa se manca un trailer diretto.
    youtubeTrailerKey: mediaAssets.data?.trailer_key || assets?.trailer_key || detail?.trailer_key || null,
    trailerItems,
    progressItem,
    hasRealProgress,
    progressPercent,
    remainingSeconds,
    season,
    episode,
    episodeTitle: String(episodeInfo?.name || "").trim(),
    episodeRuntime: Number(episodeInfo?.runtime || 0),
    episodeStillUrl,
  };
}
