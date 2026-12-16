// @ts-nocheck
import { useRef, useMemo, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";
import { Movie } from "src/types/Movie";
import { MEDIA_TYPE } from "src/types/Common";
import { MAIN_PATH } from "src/constant";
import { useHoverExpand, ExpandOverlay } from "src/hooks/useHoverExpand";
import useDeferredMediaAssets from "src/hooks/useDeferredMediaAssets";
import useAutomaticMediaAssets from "src/hooks/useAutomaticMediaAssets";
import { getCDNImageUrl } from "src/config/cdnMapping";
import ExpandedCard from "./ExpandedCard";
import { comingBadge, comingOf, platformLogoUrl } from "src/utils/coming";
import useSourceHeight from "src/hooks/useUhdTitles";
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { MyPlatformMark } from "src/components/myPlatforms/MyPlatforms";
import { providersOf, requestProviders, onProviders, keyOf as providerKey } from "src/store/userFeatures";
import NetflixStandardCard from "./NetflixStandardCard";
import { canonicalPlatformName } from "src/utils/homeSections";
import HoverTrailerOverlay from "./HoverTrailerOverlay";

interface Props {
  video: Movie;
  mediaType?: any;
  watch?: any;
  suppressHover?: boolean;
  artworkContext?: string;
  /** Didascalia titolo/meta sotto il poster (off in Top 10, dove c'è il numero). */
  caption?: boolean;
  /** Piattaforma della fila/pagina che ospita la card, se nota. */
  platformName?: string;
}

const TRAILER_HOVER_DELAY_MS = 2000;

function firstArtwork(...values: any[]) {
  for (const value of values) {
    if (!value) continue;
    if (typeof value === "string") return value;
    if (typeof value?.url === "string") return value.url;
  }
  return null;
}

function usableArtwork(value: any) {
  const raw = firstArtwork(value);
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.startsWith("/") || text.startsWith("data:") || text.startsWith("blob:")) return text;
  if (!/^https?:\/\//i.test(text)) return null;
  return text;
}

function firstUsableArtwork(...values: any[]) {
  for (const value of values) {
    const resolved = usableArtwork(value);
    if (resolved) return resolved;
  }
  return null;
}

function firstNonTmdbArtwork(...values: any[]) {
  for (const value of values) {
    const raw = usableArtwork(value);
    if (!raw) continue;
    if (/^https?:\/\/image\.tmdb\.org\//i.test(raw)) continue;
    return raw;
  }
  return null;
}

function isScSource(value: any) {
  const source = String(value || "").trim().toLowerCase();
  return !!source;
}

function unique(values: Array<string | null | undefined>) {
  const seen = new Set<string>();
  return values.filter((value): value is string => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

export default function VideoItemWithHover({ video, mediaType, watch, suppressHover = false, caption = true, platformName }: Props) {
  const navigate = useNavigate();
  const isMobile = useMediaQuery("(max-width:899px)");
  // Le card sono sempre poster verticali (TMDB, titolo stampato), anche su desktop.
  const posterCards = true;
  const ref = useRef<HTMLDivElement>(null);
  const hoverStartedAtRef = useRef(0);
  const [nearViewport, setNearViewport] = useState(false);

  const mType = mediaType || MEDIA_TYPE.Movie;
  const typeSlug = mType === MEDIA_TYPE.Tv ? "tv" : "movie";
  const id = video?.id || video?.tmdbId || video?.tmdb_id;
  const height = useSourceHeight(typeSlug, id, watch);
  // «Appena aggiunto»: la data arriva sull'item (archivio/Appena aggiunti)
  // oppure si ricava dal catalogo HLS già caricato (righe home, ricerca...).
  const catalog = useHlsCatalog();
  const addedAt = video?.coming
    ? null
    : video?.added_at || catalog.get(typeSlug, id)?.added_at || null;
  const earlyUntil = video?.coming
    ? null
    : video?.early_until || catalog.get(typeSlug, id)?.early_until || null;
  const assetInput = useMemo(() => ({ ...video, id }), [video, id]);

  const embeddedStaticReady = useMemo(() => {
    const embedded = video?.__artwork;
    if (!embedded || embedded?.active === false) return false;
    return posterCards ? !!usableArtwork(embedded?.poster_url) || !!video?.poster_path
      : !!firstUsableArtwork(embedded?.backdrop_url, embedded?.titled_backdrop_url);
  }, [video?.__artwork, video?.poster_path, posterCards]);

  useEffect(() => {
    if (embeddedStaticReady) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: "240px 320px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [embeddedStaticReady]);

  const {
    open,
    intent,
    closing,
    position,
    onEnter,
    onLeave,
    onOverlayEnter,
    onOverlayLeave,
  } = useHoverExpand(ref);

  const automaticAssets = useAutomaticMediaAssets(
    assetInput,
    mType,
    nearViewport || intent || open
  );
  const deferredAssets = useDeferredMediaAssets(
    assetInput,
    mType,
    intent || open
  );
  const assets = useMemo(
    () => ({ ...(automaticAssets || {}), ...(deferredAssets || {}) }),
    [automaticAssets, deferredAssets]
  );

  const mappedBackdrop = id ? usableArtwork(getCDNImageUrl(Number(id), "backdrop")) : null;
  const mappedPoster = id ? usableArtwork(getCDNImageUrl(Number(id), "poster")) : null;

  const embeddedScLandscape = firstUsableArtwork(
    video?.__artwork?.backdrop_url,
    video?.__artwork?.titled_backdrop_url
  );
  const embeddedScPoster = firstUsableArtwork(video?.__artwork?.poster_url);
  const tmdbPoster = typeof video?.poster_path === "string" && video.poster_path.startsWith("/")
    ? "https://image.tmdb.org/t/p/w500" + video.poster_path
    : firstUsableArtwork(video?.poster_path);

  const legacyLandscape = firstUsableArtwork(
    video?.netflix_artwork_url,
    video?.netflixArtworkUrl,
    video?.netflix_cover_url,
    video?.contextualArtwork?.artwork,
    video?.titled_backdrop_path,
    video?.titledBackdropPath,
    video?.backdrop_path,
    video?.artwork,
    video?.image,
    video?.cover_path,
    video?.cover,
    video?.image_url,
    video?.thumbnail_url
  );

  const automaticLandscape = firstUsableArtwork(
    automaticAssets?.backdrop_path,
    automaticAssets?.titled_backdrop_path
  );
  const heroLandscape = firstUsableArtwork(
    automaticAssets?.hero_backdrop_path,
    automaticAssets?.detail_backdrop_path,
    embeddedScLandscape,
    automaticLandscape
  );
  const automaticPoster = firstUsableArtwork(
    automaticAssets?.poster_path,
    automaticAssets?.poster
  );
  const explicitScPoster = firstUsableArtwork(video?.mobile_sc_poster_url);
  const automaticScPoster = automaticAssets?.poster_source === "streamingcommunity"
    ? automaticPoster
    : null;

  const landscapeCandidates = useMemo(
    () => unique([
      embeddedScLandscape,
      automaticLandscape,
      mappedBackdrop,
      legacyLandscape,
    ]),
    [embeddedScLandscape, automaticLandscape, mappedBackdrop, legacyLandscape]
  );

  const posterCandidates = useMemo(
    () => unique([
      embeddedScPoster, tmdbPoster, explicitScPoster, automaticScPoster, automaticPoster, mappedPoster, ]),
    [embeddedScPoster, tmdbPoster, explicitScPoster, automaticScPoster, automaticPoster, mappedPoster]
  );

  const imageCandidates = posterCards ? posterCandidates : landscapeCandidates;
  // Poster senza scritte (manca quello italiano): sopra si mostra il logo italiano o il titolo.
  const textlessPoster = !!(video?.poster_textless || video?.__artwork?.poster_textless);
  const overlayLogoRaw = video?.__artwork?.logo_url || video?.logo_path || null;
  const overlayLogo = typeof overlayLogoRaw === "string" && overlayLogoRaw.startsWith("/")
    ? "https://image.tmdb.org/t/p/w500" + overlayLogoRaw
    : firstUsableArtwork(overlayLogoRaw);
  const title = automaticAssets?.title || video?.title || video?.name || "";
  // Piattaforma per la didascalia: chiesta in blocco solo per le card vicine
  // allo schermo; se non arriva, la meta resta anno · tipo.
  const [, providersTick] = useState(0);
  useEffect(() => {
    if (!caption || !(nearViewport || intent || open) || !id) return undefined;
    requestProviders([providerKey(typeSlug, id)]);
    return onProviders(() => providersTick((n) => n + 1));
  }, [caption, nearViewport, intent, open, typeSlug, id]);
  const captionYear = String(video?.year || video?.release_date || video?.first_air_date || "").slice(0, 4);
  // In una fila piattaforma vince la piattaforma della fila (titoli
  // multi-piattaforma inclusi); fuori fila vince il primo provider IT reale,
  // mai un campo catalogo/coming potenzialmente vecchio.
  const captionPlatform = canonicalPlatformName(
    platformName || video?.row_platform
    || (providersOf(providerKey(typeSlug, id)) || [])[0]
    || video?.coming?.platform || video?.platform || video?.provider || ""
  );
  const captionMeta = [/^\d{4}$/.test(captionYear) ? captionYear : "", typeSlug === "tv" ? "Serie TV" : "Film", captionPlatform]
    .filter(Boolean).join(" · ");
  const detailHref = `/${MAIN_PATH.browse}/${typeSlug}/${id}`;

  const goPlay = useCallback((event?: any) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    window.scrollTo(0, 0);
    const ep = watch && typeSlug === "tv" ? `?s=${watch.season || 1}&e=${watch.episode || 1}` : "";
    navigate(`/${MAIN_PATH.watch}/${typeSlug}/${id}${ep}`);
  }, [navigate, typeSlug, id, watch]);

  const goDetail = useCallback((event?: any) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    window.scrollTo(0, 0);
    navigate(detailHref);
  }, [navigate, detailHref]);

  const handleEnter = useCallback((event?: any) => {
    if (!suppressHover && !isMobile) {
      hoverStartedAtRef.current = Date.now();
      onEnter(event);
    }
  }, [suppressHover, isMobile, onEnter]);

  // Tastiera: il focus con Tab apre l'anteprima come il passaggio del mouse.
  const handleFocus = useCallback((event?: any) => {
    // Sulla TV il fuoco arriva dal telecomando: l'anteprima coprirebbe la fila e ruberebbe le frecce.
    if (typeof document !== "undefined" && document.documentElement.classList.contains("is-tv")) return;
    const target = event?.target;
    if (target && typeof target.matches === "function" && target.matches(":focus-visible")) handleEnter(event);
  }, [handleEnter]);

  const handleBlur = useCallback((event?: any) => {
    if (!isMobile) onLeave(event);
  }, [isMobile, onLeave]);

  // Schermi touch (tablet): il primo tocco apre l'anteprima, il secondo la scheda.
  const handleCardClick = useCallback((event?: any) => {
    const touchOnly = typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(hover: none)").matches;
    if (touchOnly && !isMobile && !suppressHover && !open) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (!intent) onEnter({ currentTarget: ref.current });
      return;
    }
    if (watch) goPlay(event);
    else goDetail(event);
  }, [watch, goPlay, isMobile, suppressHover, open, intent, onEnter, goDetail]);

  const trailerUrl = assets?.resolved_trailer?.enabled && assets?.resolved_trailer?.available
    ? (assets?.resolved_trailer?.trailer_url ||
       assets?.resolved_trailer?.trailer_key ||
       assets?.resolved_trailer?.manifest_url ||
       assets?.preview_video_url)
    : null;

  const trailerDelay = useMemo(() => {
    if (!open || !hoverStartedAtRef.current) return TRAILER_HOVER_DELAY_MS;
    return Math.max(0, TRAILER_HOVER_DELAY_MS - (Date.now() - hoverStartedAtRef.current));
  }, [open, trailerUrl]);

  useEffect(() => {
    if (!intent || open || !trailerUrl || !/\.m3u8(?:$|\?)/i.test(String(trailerUrl))) return;
    const controller = new AbortController();
    fetch(String(trailerUrl), {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/vnd.apple.mpegurl, application/x-mpegURL, */*" },
    }).catch(() => {});
    return () => controller.abort();
  }, [intent, open, trailerUrl]);

  // Title logos are SC-only everywhere on the Home. Never let legacy Netflix,
  // TMDB/media-assets or generic logo fields silently replace a missing SC logo.
  const embeddedScLogo = firstUsableArtwork(video?.__artwork?.logo_url);
  const automaticScLogo = isScSource(automaticAssets?.logo_source)
    ? firstUsableArtwork(automaticAssets?.logo_path)
    : null;
  const deferredScLogo = isScSource(deferredAssets?.logo_source)
    ? firstUsableArtwork(deferredAssets?.logo_path)
    : null;
  const hoverLogoUrl = embeddedScLogo || automaticScLogo || deferredScLogo || null;

  const hoverArtwork = heroLandscape || embeddedScLandscape || automaticLandscape || mappedBackdrop || legacyLandscape;
  const hoverCoverUrl = embeddedScLandscape || automaticLandscape || mappedBackdrop || legacyLandscape || hoverArtwork;
  const hoverPoster = embeddedScPoster || automaticPoster || mappedPoster || hoverArtwork;

  // Appena il mouse entra (prima dei 300 ms di attesa) si scaricano e si decodificano
  // le immagini dell'anteprima: all'apertura sono gia' pronte e non bloccano la pagina.
  useEffect(() => {
    if ((!intent && !open) || typeof Image === "undefined") return;
    [hoverArtwork, hoverLogoUrl].forEach((url) => {
      if (!url || !/^https?:\/\//i.test(String(url))) return;
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = "high";
      image.src = url;
      if (typeof image.decode === "function") image.decode().catch(() => {});
    });
  }, [intent, open, hoverLogoUrl, hoverArtwork]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const row = node.closest('.slider-row, [data-testid="archive-grid"]');
    const syncRow = () => {
      if (!row) return;
      if (row.querySelector('[data-hover-active="true"]')) row.setAttribute("data-row-hover", "true");
      else row.removeAttribute("data-row-hover");
    };
    if (open || intent) node.setAttribute("data-hover-active", "true");
    else node.removeAttribute("data-hover-active");
    syncRow();
    return () => {
      node.removeAttribute("data-hover-active");
      syncRow();
    };
  }, [open, intent]);

  const staticReady = posterCards ? posterCandidates.length > 0
    : landscapeCandidates.length > 0 && (!!embeddedScLandscape || !!automaticAssets?.card_ready);
  if (!staticReady) return null;

  return (
    <>
      <NetflixStandardCard
        ref={ref}
        imageUrl={imageCandidates[0] || null}
        imageCandidates={imageCandidates.slice(1)}
        fallbackImageUrl={null}
        embeddedTitleTreatment={true}
        portrait={posterCards}
        titleOverlay={posterCards && textlessPoster ? { logo: overlayLogo, title } : null}
        title={title}
        href={watch ? `/${MAIN_PATH.watch}/${typeSlug}/${id}${typeSlug === "tv" ? `?s=${watch.season || 1}&e=${watch.episode || 1}` : ""}` : detailHref}
        onClick={handleCardClick}
onMouseEnter={handleEnter}
onFocus={handleFocus}
onBlur={handleBlur}
        onMouseLeave={isMobile ? undefined : onLeave}
        watch={watch}
        testId={`video-card-${id}`}
        comingBadge={comingBadge(video)}
        addedAt={addedAt}
        earlyUntil={earlyUntil}
        heightLabel={height}
        mark={video?.coming ? null : <MyPlatformMark type={video?.type || video?.media_type || mediaType} id={id} />}
        comingLogo={platformLogoUrl(comingOf(video))}
        showCaption={caption}
        captionMeta={captionMeta}
      />

      {open && !suppressHover && !isMobile ? (
        <ExpandOverlay
          position={position}
          closing={closing}
          onMouseEnter={onOverlayEnter}
          onMouseLeave={onOverlayLeave}
          onClick={goDetail}
          testId={`hover-overlay-${id}`}
        >
          <ExpandedCard showTitle={!hoverLogoUrl}
            item={{
              ...video,
              ...assets,
              id,
              preview_video_url: "",
              netflix_artwork_url: hoverArtwork || undefined,
              netflixArtworkUrl: undefined,
              netflix_cover_url: undefined,
              contextualArtwork: undefined,
              artwork: undefined,
              image: undefined,
              image_url: undefined,
              thumbnail_url: undefined,
              backdrop_path: hoverArtwork || null,
              titled_backdrop_path: null,
              cover_path: null,
              cover: null,
              poster_path: hoverPoster || null,
              poster: null,
              logo_path: hoverLogoUrl || null,
              logo: null,
              title_logo_path: null,
            }}
            mediaType={mType}
            onPlay={goPlay}
            onDetail={goDetail}
            watch={watch}
          />
          <HoverTrailerOverlay
            url={trailerUrl}
            logoUrl={hoverLogoUrl}
            coverUrl={hoverCoverUrl}
            delay={trailerDelay}
            onOpen={goDetail}
          />
        </ExpandOverlay>
      ) : null}
    </>
  );
}
