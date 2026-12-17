// @ts-nocheck
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import useMediaQuery from "@mui/material/useMediaQuery";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import IconButton from "@mui/material/IconButton";
import VolumeUpIcon from "@mui/icons-material/VolumeUp";
import VolumeOffIcon from "@mui/icons-material/VolumeOff";
import ReplayIcon from "@mui/icons-material/Replay";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";

import useOffSetTop from "src/hooks/useOffSetTop";
import { MEDIA_TYPE } from "src/types/Common";
import { MAIN_PATH } from "src/constant";
import { useGetAppendedVideosQuery } from "src/store/slices/discover";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import useAutomaticMediaAssets from "src/hooks/useAutomaticMediaAssets";
import useResolvedTrailer from "src/hooks/useResolvedTrailer";
import useLocalAvailability, { SoonIcon, PlayGate } from "src/hooks/useLocalAvailability";
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { firstAvailableEpisode } from "src/utils/firstEpisode";

import TrailerPlayer from "./TrailerPlayer";
import HeroAmbient from "./HeroAmbient";
import { youTubeKey } from "./YouTubeTrailer";
import { autoplayAllowed } from "src/utils/videoBudget";
import { heroBackdropSize, resizeTmdb } from "src/utils/heroImage";
import "./NetflixHeroExact.css";
import "./hero-fallback.css";

const DEFAULT_FEATURED_ID = 202208;
const DEFAULT_FEATURED_TYPE = MEDIA_TYPE.Tv;
const TRAILER_DELAY_MS = 3500; // copertina intera 3,5 s, poi crossfade al trailer
const STREAM_CACHE_PREFIX = "watch_stream_cache:";

function firstValue(...values: any[]) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

/** Copertina hero: percorso TMDB, URL TMDB o artwork esterno già pronto. */
function heroArtworkUrl(value: any, size: string) {
  const raw = typeof value === "string" ? value : typeof value?.url === "string" ? value.url : "";
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return resizeTmdb(text, size);
  if (/^\/(?:api|assets|static|uploads|media|images)\//i.test(text)) return text;
  if (text.startsWith("/")) return `https://image.tmdb.org/t/p/${size}${text}`;
  return null;
}

function artworkIdentity(value: any) {
  const raw = typeof value === "string" ? value : typeof value?.url === "string" ? value.url : "";
  const text = String(raw || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text, "https://doveguardarlo.eu");
    const tmdb = url.pathname.match(/\/t\/p\/[^/]+\/(.+)$/);
    return decodeURIComponent(tmdb?.[1] || url.pathname).replace(/^\/+/, "").toLowerCase();
  } catch {
    return text.split(/[?#]/)[0].replace(/^\/+/, "").toLowerCase();
  }
}

function sameArtwork(a: any, b: any) {
  const left = artworkIdentity(a);
  const right = artworkIdentity(b);
  return !!left && !!right && left === right;
}

function cachePrefetchedStream(typeSlug: string, id: number, data: any) {
  if (!data?.success || !data?.stream || typeof window === "undefined") return;
  const season = typeSlug === "tv" ? 1 : 0;
  const episode = typeSlug === "tv" ? 1 : 0;
  const logicalKey = `${typeSlug}:${id}:${season}:${episode}`;
  const now = Date.now();

  try {
    sessionStorage.setItem(
      STREAM_CACHE_PREFIX + logicalKey,
      JSON.stringify({
        stream: data.stream,
        type: data.type || "hls",
        source: data.source,
        savedAt: now,
      })
    );

    const legacyPayload = JSON.stringify({ data, ts: now, timestamp: now });
    [
      `stream:${typeSlug}:${id}:${season}:${episode}`,
      `stream_${typeSlug}_${id}_${season}_${episode}`,
      `stream-${typeSlug}-${id}-${season}-${episode}`,
    ].forEach((key) => sessionStorage.setItem(key, legacyPayload));
  } catch {}
}

function normalizeGenreNames(detail: any, assets: any) {
  const candidates = [detail?.genres, assets?.genres, assets?.genre_names, assets?.genreNames];
  for (const value of candidates) {
    if (!value) continue;

    if (Array.isArray(value)) {
      const names = value
        .map((entry: any) => (typeof entry === "string" ? entry : entry?.name))
        .filter(Boolean);
      if (names.length) return names;
    }

    if (typeof value === "string") {
      const names = value
        .split(/[|,•]/)
        .map((entry) => entry.trim())
        .filter(Boolean);
      if (names.length) return names;
    }
  }

  return [];
}

function yearFromDetail(detail: any) {
  const raw = firstValue(
    detail?.first_air_date,
    detail?.release_date,
    detail?.air_date,
    detail?.year
  );
  if (!raw) return "";

  const match = String(raw).match(/\d{4}/);
  return match?.[0] || "";
}

function runtimeLabel(detail: any) {
  const runtime = Number(firstValue(detail?.runtime, detail?.episode_run_time?.[0], 0));
  if (!runtime) return "";
  if (runtime < 60) return `${runtime} min`;

  const hours = Math.floor(runtime / 60);
  const minutes = runtime % 60;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

function certificationFromDetail(detail: any, hero: any, assets: any) {
  const direct = firstValue(
    hero?.certification,
    hero?.age,
    hero?.contentRating,
    detail?.certification,
    detail?.content_rating,
    detail?.contentRating,
    assets?.certification,
    assets?.content_rating,
    assets?.contentRating
  );
  if (direct) return String(direct);

  const ratings = detail?.content_ratings?.results;
  if (Array.isArray(ratings)) {
    const preferred =
      ratings.find((entry: any) => entry?.iso_3166_1 === "IT") ||
      ratings.find((entry: any) => entry?.iso_3166_1 === "US") ||
      ratings.find((entry: any) => entry?.rating);
    if (preferred?.rating) return String(preferred.rating);
  }

  const releases = detail?.release_dates?.results;
  if (Array.isArray(releases)) {
    const preferred =
      releases.find((entry: any) => entry?.iso_3166_1 === "IT") ||
      releases.find((entry: any) => entry?.iso_3166_1 === "US") ||
      releases[0];

    const certification = preferred?.release_dates?.find(
      (entry: any) => entry?.certification
    )?.certification;

    if (certification) return String(certification);
  }

  return "";
}

function normalizeAge(value: string) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^\d{1,2}$/.test(text)) return `${text}+`;
  return text;
}

function normalizeCallouts(...values: any[]) {
  for (const value of values) {
    if (!value) continue;

    if (Array.isArray(value)) {
      const texts = value
        .map((entry: any) =>
          typeof entry === "string"
            ? entry
            : firstValue(entry?.text, entry?.label, entry?.title)
        )
        .filter(Boolean)
        .map(String);

      if (texts.length) return texts.slice(0, 2);
    }

    if (typeof value === "string") return [value];
  }

  return [];
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M6.2 3.2a1 1 0 0 1 1.51-.86l12.1 8.1a1.86 1.86 0 0 1 0 3.12l-12.1 8.1A1 1 0 0 1 6.2 20.8z"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 10.6v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="7.3" r="1.15" fill="currentColor" />
    </svg>
  );
}

export default function HeroSection({ mediaType: _mediaType, initialHero = null }) {
  const navigate = useNavigate();
  const heroSettings = initialHero;
  const heroLoading = false;
  const { getProgress } = useContinueWatching();
  const catalog = useHlsCatalog();
  const isPhone = useMediaQuery("(max-width:899px)");

  const featuredId = useMemo(
    () =>
      heroSettings?.contentId
        ? parseInt(heroSettings.contentId)
        : DEFAULT_FEATURED_ID,
    [heroSettings?.contentId]
  );

  const featuredMediaType = useMemo(() => {
    if (heroSettings?.mediaType) {
      return heroSettings.mediaType === "movie"
        ? MEDIA_TYPE.Movie
        : MEDIA_TYPE.Tv;
    }

    return DEFAULT_FEATURED_TYPE;
  }, [heroSettings?.mediaType]);

  const typeSlug =
    featuredMediaType === MEDIA_TYPE.Movie ? "movie" : "tv";

  // Primo episodio disponibile: la serie in evidenza può partire da una
  // stagione successiva alla prima.
  const firstEpisode = typeSlug === "tv"
    ? firstAvailableEpisode(catalog.get("tv", featuredId)?.episodes)
    : null;

  const skipQueries = heroLoading || !featuredId;
  const inlineDetail =
    heroSettings?.detail?.id === featuredId ? heroSettings.detail : null;
  const inlineAssets = heroSettings?.assets || null;

  const { data: fetchedDetail } = useGetAppendedVideosQuery(
    { mediaType: featuredMediaType, id: featuredId },
    { skip: skipQueries || !!inlineDetail }
  );

  const detailData = inlineDetail || fetchedDetail;

  const automaticAssets = useAutomaticMediaAssets(
    {
      id: featuredId,
      type: typeSlug,
      title:
        detailData?.name ||
        detailData?.title ||
        heroSettings?.customTitle ||
        heroSettings?.title ||
        "",
      original_title:
        detailData?.original_name ||
        detailData?.original_title ||
        "",
    },
    featuredMediaType,
    !skipQueries
  );

  // L'artwork automatico esclude di proposito i loghi TMDB (politica card),
  // mentre /api/public/hero li fornisce in assets.logo_path. Se la Hero di
  // riserva non ha assets inline, media-assets è la sorgente ufficiale TMDB
  // del logo: senza questa richiesta restava solo il nome in testo normale.
  const knownLogo =
    automaticAssets?.logo_path ||
    automaticAssets?.fallback_logo_path ||
    inlineAssets?.logo_path ||
    inlineAssets?.logo_url ||
    inlineAssets?.fallback_logo_path ||
    heroSettings?.logo_path ||
    heroSettings?.logoUrl ||
    heroSettings?.logo_url ||
    detailData?.logo_path ||
    detailData?.logo_url ||
    detailData?.netflix_logo_url ||
    null;
  const { data: mediaAssets } = useQuery({
    queryKey: ["hero-media-assets-logo", typeSlug, featuredId],
    queryFn: async ({ signal }: any) => {
      const response = await fetch(`/api/public/media-assets/${typeSlug}/${featuredId}`, {
        signal,
        headers: { Accept: "application/json" },
      });
      return response.ok ? response.json() : null;
    },
    enabled: !skipQueries,
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const assets = useMemo(
    () => ({
      ...(automaticAssets || {}),
      ...(inlineAssets || {}),
      logo_path:
        automaticAssets?.logo_path ||
        automaticAssets?.fallback_logo_path ||
        inlineAssets?.logo_path ||
        inlineAssets?.logo_url ||
        inlineAssets?.fallback_logo_path ||
        heroSettings?.logo_path ||
        heroSettings?.logoUrl ||
        heroSettings?.logo_url ||
        detailData?.logo_path ||
        detailData?.logo_url ||
        detailData?.netflix_logo_url ||
        mediaAssets?.logo_path ||
        null,
      fallback_logo_path:
        inlineAssets?.logo_path ||
        inlineAssets?.logo_url ||
        inlineAssets?.fallback_logo_path ||
        automaticAssets?.fallback_logo_path ||
        mediaAssets?.logo_path ||
        null,
      backdrop_path:
        inlineAssets?.backdrop_path ||
        automaticAssets?.backdrop_path ||
        null,
      titled_backdrop_path:
        inlineAssets?.titled_backdrop_path ||
        automaticAssets?.titled_backdrop_path ||
        null,
      hero_backdrop_path:
        inlineAssets?.hero_backdrop_path ||
        automaticAssets?.hero_backdrop_path ||
        null,
      detail_backdrop_path:
        inlineAssets?.detail_backdrop_path ||
        automaticAssets?.detail_backdrop_path ||
        null,
    }),
    [automaticAssets, inlineAssets, heroSettings, detailData, mediaAssets]
  );

  const resolvedTrailer = useResolvedTrailer(
    featuredMediaType,
    featuredId,
    !skipQueries
  );
  // Trailer diretto se c'è, altrimenti il trailer ufficiale YouTube indicato da TMDB.
  const trailerKey = resolvedTrailer.url || youTubeKey(assets?.trailer_key || detailData?.trailer_key);

  const [muted, setMuted] = useState(true);
  const [trailerGateOpen, setTrailerGateOpen] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoEnded, setVideoEnded] = useState(false);
  // Con «Riduci movimento» o risparmio dati il trailer non parte da solo: si avvia con il pulsante.
  const [autoTrailer] = useState(() => autoplayAllowed());
  const [trailerRequested, setTrailerRequested] = useState(false);
  // Livelli backdrop per la dissolvenza: il precedente resta visibile finche'
  // il nuovo non e' davvero caricato (rotazione hero senza buchi neri).
  const [heroLayers, setHeroLayers] = useState<{ current: string | null; previous: string | null }>({ current: null, previous: null });
  const [infoTarget, setInfoTarget] = useState(false);

  const isOffset = useOffSetTop(
    typeof window !== "undefined" ? window.innerHeight * 0.6 : 600
  );

  // Copertina orizzontale con logo già incorporato nella fonte (backdrop
  // TMDB con lingua it/en, o artwork embedded): niente logo sovrapposto
  // finché si vede la copertina. Se manca (o parte il trailer, che la
  // copre), si mostra l'asset logo ufficiale; il testo normale è solo
  // l'ultimo fallback quando nessun logo reale è disponibile/caricabile.
  const titledUrl = useMemo(
    () =>
      heroArtworkUrl(
        inlineAssets?.titled_backdrop_path ||
          inlineAssets?.titled_backdrop_url ||
          automaticAssets?.titled_backdrop_path ||
          detailData?.titled_backdrop_path ||
          detailData?.titled_backdrop_url,
        heroBackdropSize()
      ),
    [inlineAssets?.titled_backdrop_path, inlineAssets?.titled_backdrop_url, automaticAssets?.titled_backdrop_path, detailData?.titled_backdrop_path, detailData?.titled_backdrop_url]
  );

  const backdropUrl = useMemo(() => {
    if (heroSettings?.customBackdrop) return resizeTmdb(heroSettings.customBackdrop, heroBackdropSize());

    return heroArtworkUrl(
      assets?.hero_backdrop_path ||
        assets?.backdrop_path ||
        detailData?.backdrop_path ||
        assets?.detail_backdrop_path,
      heroBackdropSize()
    );
  }, [
    heroSettings?.customBackdrop,
    assets?.hero_backdrop_path,
    assets?.backdrop_path,
    assets?.detail_backdrop_path,
    assets?.titled_backdrop_path,
    detailData?.backdrop_path,
  ]);

  const fallbackBackdropUrl = useMemo(
    () => heroArtworkUrl(assets?.fallback_backdrop_path, heroBackdropSize()),
    [assets?.fallback_backdrop_path]
  );

  // Catena di riserva completa: backdrop -> backdrop alternativo -> poster ->
  // placeholder brand (sempre presente nel markup). Mai hero nero.
  const posterUrl = heroArtworkUrl(
    heroSettings?.hero_poster_path || assets?.poster_path || detailData?.poster_path,
    isPhone ? "w500" : "w780"
  );
  const heroCandidates = useMemo(() => {
    // Telefono: prima le copertine orizzontali (logo incorporato o backdrop
    // intero 16/9); il poster verticale è solo l'ultima riserva, mostrato
    // intero (contain) sopra il suo sfondo sfocato, mai tagliato.
    const ordered = [titledUrl, backdropUrl, fallbackBackdropUrl, posterUrl];
    return [...new Set(ordered.filter(Boolean))];
  }, [titledUrl, posterUrl, backdropUrl, fallbackBackdropUrl]);
  const heroCandidatesKey = heroCandidates.join("|");

  // Precarica il primo candidato che carica davvero e solo allora lo mostra,
  // in dissolvenza sopra il precedente. Se nessuno carica, resta il precedente
  // (o il placeholder brand): niente viewport nero, niente spinner.
  useEffect(() => {
    if (!heroCandidates.length) return undefined;
    let cancelled = false;
    const tryCandidate = (index: number) => {
      if (cancelled || index >= heroCandidates.length) return;
      const src = heroCandidates[index];
      const probe = new Image();
      probe.decoding = "async";
      (probe as any).fetchPriority = "high";
      probe.onload = () => {
        if (cancelled) return;
        setHeroLayers((layers) =>
          layers.current === src
            ? layers
            : { current: src, previous: layers.current }
        );
      };
      probe.onerror = () => tryCandidate(index + 1);
      probe.src = src;
    };
    tryCandidate(0);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroCandidatesKey]);

  // A dissolvenza finita il livello precedente si toglie.
  useEffect(() => {
    if (!heroLayers.previous) return undefined;
    const timer = window.setTimeout(
      () => setHeroLayers((layers) => ({ ...layers, previous: null })),
      520
    );
    return () => window.clearTimeout(timer);
  }, [heroLayers.previous, heroLayers.current]);

  const displayTitle =
    heroSettings?.customTitle ||
    detailData?.name ||
    detailData?.title ||
    heroSettings?.title ||
    assets?.title ||
    "";

  const displayDescription =
    heroSettings?.customDescription ||
    detailData?.overview ||
    "";

  const seasonLabel = heroSettings?.seasonLabel || "";

  const attributes = useMemo(() => {
    const genres = normalizeGenreNames(detailData, assets);
    const year = yearFromDetail(detailData);
    const age = normalizeAge(
      certificationFromDetail(detailData, heroSettings, assets)
    );

    let duration = seasonLabel;

    if (!duration && typeSlug === "tv") {
      const seasons = Number(
        firstValue(
          detailData?.number_of_seasons,
          detailData?.seasons_count,
          0
        )
      );

      if (seasons) {
        duration = `${seasons} ${seasons === 1 ? "stagione" : "stagioni"}`;
      }
    }

    if (!duration && typeSlug === "movie") {
      duration = runtimeLabel(detailData);
    }

    return [
      { text: typeSlug === "tv" ? "Serie" : "Film" },
      genres[0] ? { text: genres[0] } : null,
      year ? { text: year } : null,
      duration ? { text: duration } : null,
      age ? { text: age, age: true } : null,
    ].filter(Boolean);
  }, [
    detailData,
    assets,
    heroSettings,
    seasonLabel,
    typeSlug,
  ]);

  const callouts = useMemo(() => {
    const explicit = normalizeCallouts(
      heroSettings?.callouts,
      heroSettings?.heroCallouts,
      detailData?.callouts,
      assets?.callouts
    );

    if (explicit.length) return explicit;

    const derived: string[] = [];

    if (detailData?.next_episode_to_air) {
      derived.push("Nuovi episodi in arrivo");
    }

    const weeks = Number(
      firstValue(
        heroSettings?.top10Weeks,
        detailData?.top10_weeks,
        detailData?.weeks_in_top10,
        assets?.top10Weeks,
        0
      )
    );

    if (weeks > 0) {
      derived.push(
        `${weeks} ${weeks === 1 ? "settimana" : "settimane"} nella Top 10`
      );
    }

    if (!derived.length) {
      derived.push("Disponibile ora");
      derived.push(typeSlug === "tv" ? "Serie" : "Film");
    }

    return derived.slice(0, 2);
  }, [heroSettings, detailData, assets, typeSlug]);

  useEffect(() => {
    setTrailerGateOpen(false);
    setVideoEnded(false);
    setVideoPlaying(false);
    setInfoTarget(false);
    setMuted(true);
    setTrailerRequested(false);

    const timer = window.setTimeout(
      () => setTrailerGateOpen(true),
      TRAILER_DELAY_MS
    );

    return () => window.clearTimeout(timer);
  }, [featuredId, typeSlug]);

  // Se la sorgente del trailer cambia (es. da YouTube a diretto appena risolto),
  // il «primo fotogramma» precedente non vale più: la copertina torna a coprire
  // finché la nuova sorgente non segnala un fotogramma reale (TrailerPlayer).
  useEffect(() => { setVideoPlaying(false); }, [trailerKey]);

  const trailerWanted = autoTrailer || trailerRequested;
  const videoMounted = !!trailerKey && !videoEnded && trailerWanted;
  const videoShouldPlay =
    trailerGateOpen && !!trailerKey && !videoEnded && !isOffset && trailerWanted;
  const videoActive = videoShouldPlay && videoPlaying;

  // Logo ufficiale come asset separato. Prima veniva raccolto in
  // assets.logo_path ma mai renderizzato: con backdrop pulito (o trailer
  // attivo sopra la copertina titolata) compariva solo il nome normale.
  // Un titolo personalizzato in admin resta invece testo, come anteprima.
  const [failedLogoUrls, setFailedLogoUrls] = useState<string[]>([]);
  useEffect(() => { setFailedLogoUrls([]); }, [featuredId, typeSlug]);
  const logoCandidates = useMemo(() => {
    const raw = [
      automaticAssets?.logo_path,
      automaticAssets?.fallback_logo_path,
      inlineAssets?.logo_path,
      inlineAssets?.logo_url,
      inlineAssets?.fallback_logo_path,
      heroSettings?.logo_path,
      heroSettings?.logoUrl,
      heroSettings?.logo_url,
      detailData?.logo_path,
      detailData?.logo_url,
      detailData?.netflix_logo_url,
      mediaAssets?.logo_path,
      assets?.logo_path,
      assets?.fallback_logo_path,
    ];
    return [...new Set(raw.map((value) => heroArtworkUrl(value, "w500")).filter(Boolean))];
  }, [automaticAssets, inlineAssets, heroSettings, detailData, mediaAssets, assets]);
  const logoUrl = logoCandidates.find((url) => !failedLogoUrls.includes(url)) || null;
  const handleLogoError = useCallback((url: string) => {
    setFailedLogoUrls((failed) => (failed.includes(url) ? failed : [...failed, url]));
  }, []);

  const handleVideoEnded = useCallback(() => {
    setVideoEnded(true);
    setVideoPlaying(false);
    setInfoTarget(false);
  }, []);

  const handleVideoPlaying = useCallback(() => {
    setVideoPlaying(true);
    setInfoTarget(true);
  }, []);

  const handleReplay = useCallback(() => {
    setVideoEnded(false);
    setVideoPlaying(false);
    setInfoTarget(false);
    setTrailerGateOpen(false);

    window.setTimeout(() => {
      setTrailerGateOpen(true);
    }, 60);
  }, []);

  const prefetchedRef = useRef("");

  useEffect(() => {
    prefetchedRef.current = "";
  }, [featuredId, typeSlug]);

  const prefetchStream = useCallback(() => {
    const identity = `${typeSlug}:${featuredId}`;

    if (!featuredId || prefetchedRef.current === identity) return;
    prefetchedRef.current = identity;

    const url =
      typeSlug === "tv"
        ? `/api/player/tv/${featuredId}/${firstEpisode?.season || 1}/${firstEpisode?.episode || 1}`
        : `/api/player/movie/${featuredId}`;

    fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        return response.json();
      })
      .then((data) => cachePrefetchedStream(typeSlug, featuredId, data))
      .catch(() => {
        prefetchedRef.current = "";
      });
  }, [typeSlug, featuredId, firstEpisode]);


const handlePlay = () => {
    const progress = typeSlug === "tv" ? null : getProgress(featuredId);
    const startTime = progress?.progress
      ? Math.floor(progress.progress)
      : 0;

    const params = new URLSearchParams();
    if (typeSlug === "tv") {
      params.set("s", String(firstEpisode?.season || 1));
      params.set("e", String(firstEpisode?.episode || 1));
    }
    if (startTime > 0) params.set("t", String(startTime));
    navigate(`/${MAIN_PATH.watch}/${typeSlug}/${featuredId}` + (params.toString() ? "?" + params : ""));
  };

  const handleMoreInfo = () => {
    navigate(`/${MAIN_PATH.browse}/${typeSlug}/${featuredId}`);
  };

  // Telefono come desktop, in modalità mobile: card inset arrotondata,
  // copertina e trailer a tutto riquadro in cover (niente fascia 16/9
  // in alto con metà card vuota sotto), trailer dopo 3,5 s, luce
  // ambientale dietro la card e meta/pulsanti sopra l'immagine in
  // basso. La copertina si mostra subito dal primo candidato noto
  // (come desktop): aspettare la sonda lasciava il primo stato nero.
  if (isPhone) {
    const posterSrc = posterUrl;
    const mobileImage = heroLayers.current || heroCandidates[0] || null;
    const mobileIsPoster = !!mobileImage && mobileImage === posterSrc;
    const mobileTitled = !!mobileImage && !!titledUrl && sameArtwork(mobileImage, titledUrl);
    const chips = attributes.filter((attribute: any) => !attribute.age).slice(0, 4);
    const age = attributes.find((attribute: any) => attribute.age);
    return (
      <section className="dgh" data-testid="mobile-hero" aria-label={`In evidenza: ${displayTitle}`}>
       <div className="dg-hero-wrap">
        <HeroAmbient variant="mobile" active={videoActive} fallbackImage={mobileImage} />
        <div className={"dgh__card" + (mobileTitled ? " is-titled" : "")} data-titled={mobileTitled ? "true" : "false"} data-logo={logoUrl ? "official" : "fallback"} data-video-active={videoActive ? "true" : "false"}>
         <div className="dgh__media" data-testid="mobile-hero-media">
          <div className="dg-hero-placeholder" aria-hidden="true" data-letter={(displayTitle || "D").trim().charAt(0).toUpperCase()} />
          {mobileImage ? (
            <img className="dgh__fill" src={mobileImage} alt="" aria-hidden="true" decoding="async" />
          ) : null}
          {heroLayers.previous ? (
            <img className="dgh__image" src={heroLayers.previous} alt="" aria-hidden="true" decoding="async" />
          ) : null}
          {mobileImage ? (
            <img
              key={mobileImage}
              className={"dgh__image" + (mobileIsPoster ? " is-poster" : "")}
              src={mobileImage}
              alt=""
              aria-hidden="true"
              fetchPriority="high"
              loading="eager"
              decoding="async"
            />
          ) : null}
          {videoMounted ? (
            <div
              className="dgh__trailer"
              data-testid="mobile-hero-trailer"
              data-playing={videoActive ? "true" : "false"}
              style={{ opacity: videoActive ? 1 : 0 }}
            >
              <TrailerPlayer
                videoKey={trailerKey}
                poster={mobileImage || titledUrl || backdropUrl || posterUrl}
                muted={muted}
                playing={videoShouldPlay}
                loop={false}
                zoom={1}
                onEnded={handleVideoEnded}
                onPlaying={handleVideoPlaying}
              />
            </div>
          ) : null}
          <div className="dgh__shade" aria-hidden="true" />
          {trailerKey ? (
            <button
              type="button"
              className="dgh__sound"
              data-testid={!trailerWanted ? "mobile-hero-trailer-start" : videoEnded ? "mobile-hero-trailer-replay" : "mobile-hero-audio-toggle"}
              aria-label={!trailerWanted ? "Riproduci il trailer" : videoEnded ? "Riproduci di nuovo il trailer" : muted ? "Volume disattivato" : "Volume attivato"}
              onClick={!trailerWanted ? () => setTrailerRequested(true) : videoEnded ? handleReplay : () => setMuted((value) => !value)}
            >
              {!trailerWanted ? <PlayArrowRoundedIcon /> : videoEnded ? <ReplayIcon /> : muted ? <VolumeOffIcon /> : <VolumeUpIcon />}
            </button>
          ) : null}
         </div>
          <div className="dgh__body">
            {mobileTitled && !videoActive ? (
              <h1 className="dg-sr-only">{displayTitle || "In evidenza"}</h1>
            ) : logoUrl ? (
              <h1 className="dgh__logo-wrap">
                <img
                  key={logoUrl}
                  className="dgh__logo"
                  data-testid="mobile-hero-logo"
                  src={logoUrl}
                  alt={displayTitle || "In evidenza"}
                  fetchPriority="high"
                  loading="eager"
                  decoding="async"
                  onError={() => handleLogoError(logoUrl)}
                />
              </h1>
            ) : (
              <h1 className="dgh__title" data-testid="mobile-hero-title-fallback">{displayTitle || "In evidenza"}</h1>
            )}
            {chips.length || age ? (
              <p className="dgh__meta">
                {chips.map((attribute: any, index: number) => (
                  <span key={`${attribute.text}-${index}`}>{attribute.text}</span>
                ))}
                {age ? <span className="dgh__age">{age.text}</span> : null}
              </p>
            ) : null}
            <div className="dgh__actions">
              <button
                type="button"
                className="dgh__btn dgh__btn--main"
                data-testid="mobile-hero-watch" onClick={handlePlay}>
                <PlayArrowRoundedIcon /><span>Guarda</span>
              </button>
              <button type="button" className="dgh__btn dgh__btn--ghost" data-testid="mobile-hero-info" onClick={handleMoreInfo}>
                <InfoOutlinedIcon sx={{ fontSize: 21 }} />
                <span>Info</span>
              </button>
            </div>
          </div>
        </div>
       </div>
      </section>
    );
  }

  // Mostra subito il primo candidato noto: aspettare la sonda Image lasciava
  // il primo stato scuro anche quando la copertina titolata era già disponibile.
  const displayBackdrop = heroLayers.current || heroCandidates[0] || null;
  const heroTitled = !!displayBackdrop && !!titledUrl && sameArtwork(displayBackdrop, titledUrl);
  return (
   <div className="dg-hero-wrap">
    <HeroAmbient active={videoActive} fallbackImage={displayBackdrop} />
    <Box
      component="section"
      data-uia="billboard"
      data-titled={heroTitled ? "true" : "false"} data-logo={logoUrl ? "official" : "fallback"} data-video-active={videoActive ? "true" : "false"}
      aria-label={`Contenuti consigliati: ${displayTitle}`}
      data-testid="hero-section"
      data-compact={infoTarget ? "true" : "false"}
      className="netflix-home-billboard"
    >
      <div className="dg-hero-placeholder" aria-hidden="true" data-letter={(displayTitle || "D").trim().charAt(0).toUpperCase()} />
      {/* Stessa copertina sfocata a tutto riquadro: la Hero è grande e più
          larga di 16:9, la copertina intera (contain, logo incorporato)
          sta sopra senza tagli e senza bande vuote ai lati. */}
      {displayBackdrop ? (
        <img className="dg-hero-fill" src={displayBackdrop} alt="" aria-hidden="true" decoding="async" />
      ) : null}
      {heroLayers.previous ? (
        <Box
          component="img"
          src={heroLayers.previous}
          alt=""
          aria-hidden="true"
          className="netflix-home-backdrop"
          decoding="async"
          sx={{ opacity: 1 }}
        />
      ) : null}
      {displayBackdrop ? (
        <Box
          key={displayBackdrop}
          component="img"
          src={displayBackdrop}
          alt=""
          aria-hidden="true"
          data-uia="billboard-background-media+image"
          data-testid="hero-backdrop"
          className="netflix-home-backdrop"
          fetchPriority="high"
          loading="eager"
          decoding="async"
          sx={{ opacity: 1 }}
        />
      ) : null}

      {/* Transizione senza fotogramma nero: la copertina resta montata e opaca
          sotto il trailer per tutta la riproduzione; è solo il livello video a
          entrare in dissolvenza sopra di lei, e solo dopo il primo fotogramma
          reale (videoActive). Spegnere anche la copertina creava un calo a
          nero a metà crossfade, sopra i fondi scuri del billboard. */}
      {videoMounted ? (
        <Box
          data-uia="billboard-background-media+player"
          data-testid="hero-trailer"
          data-playing={videoActive ? "true" : "false"}
          className="netflix-home-video-layer"
          sx={{
            opacity: videoActive ? 1 : 0,
            transition: "opacity 420ms ease-out",
            pointerEvents: "none",
          }}
        >
          <TrailerPlayer
            videoKey={trailerKey}
            poster={displayBackdrop || titledUrl || backdropUrl || posterUrl}
            muted={muted}
            playing={videoShouldPlay}
            loop={false}
            zoom={1}
            onEnded={handleVideoEnded}
            onPlaying={handleVideoPlaying}
          />
        </Box>
      ) : null}

      <Box aria-hidden="true" className="netflix-home-shade" />

      {/* Tolto il marchio rosso «F» (stile «N» delle produzioni originali Netflix, lettera del
          vecchio nome FlixIT): il sito non produce i titoli e il marchio non era il suo. */}
      {trailerKey ? (
        <Box
          className="netflix-home-volume-wrap"
          data-uia="billboard-controls"
          data-testid="hero-controls"
        >
          {!trailerWanted ? (
            <IconButton
              aria-label="Riproduci il trailer"
              onClick={() => setTrailerRequested(true)}
              data-testid="hero-trailer-start"
              className="netflix-home-replay-button"
            >
              <PlayArrowRoundedIcon />
            </IconButton>
          ) : videoEnded ? (
            <IconButton
              aria-label="Riproduci di nuovo il trailer"
              onClick={handleReplay}
              className="netflix-home-replay-button"
            >
              <ReplayIcon />
            </IconButton>
          ) : (
            <IconButton
              aria-label={
                muted ? "Volume disattivato" : "Volume attivato"
              }
              onClick={() => setMuted((value) => !value)}
              data-testid="hero-audio-toggle"
              className="netflix-home-volume-button"
            >
              {muted ? <VolumeOffIcon /> : <VolumeUpIcon />}
            </IconButton>
          )}
        </Box>
      ) : null}

      <Box
        className="netflix-home-content"
        data-testid="hero-content"
      >
        <Box
          className="netflix-home-title-block"
          data-uia="billboard-title"
        >
          {heroTitled && !videoActive ? (
            <Box className="dg-sr-only" data-testid="hero-title-titled">
              {displayTitle || "In evidenza"}
            </Box>
          ) : logoUrl ? (
            <Box
              key={logoUrl}
              component="img"
              className="netflix-home-logo"
              data-testid="hero-logo"
              src={logoUrl}
              alt={displayTitle || "In evidenza"}
              fetchPriority="high"
              loading="eager"
              decoding="async"
              onError={() => handleLogoError(logoUrl)}
            />
          ) : (
            <Box
              className="netflix-home-title-fallback"
              data-testid="hero-title-fallback"
            >
              {displayTitle || "In evidenza"}
            </Box>
          )}

          {attributes.length ? (
            <Box
              className="netflix-home-attributes"
              data-uia="attributes-elements"
            >
              {attributes.map(
                (attribute: any, index: number) => (
                  <Box
                    key={`${attribute.text}-${index}`}
                    sx={{ display: "contents" }}
                  >
                    {index > 0 ? (
                      <span
                        className="netflix-home-attribute-dot"
                        aria-hidden="true"
                      >
                        •
                      </span>
                    ) : null}

                    <span
                      className={
                        attribute.age
                          ? "netflix-home-attribute netflix-home-age"
                          : "netflix-home-attribute"
                      }
                    >
                      {attribute.text}
                    </span>
                  </Box>
                )
              )}
            </Box>
          ) : null}
        </Box>

        <Box
          className="netflix-home-metadata"
          data-uia="billboard-metadata"
          data-testid="hero-overview"
        >
          {displayDescription}
        </Box>

        <Box className="netflix-home-actions-row">
          <Box
            className="netflix-home-actions"
            data-uia="billboard-actions"
          >
            <Box
              component="button"
              type="button"
              aria-label="Guarda" data-testid="hero-watch"
              className="netflix-home-action netflix-home-action-play" onClick={handlePlay}>
              <PlayArrowRoundedIcon /><span>Guarda</span>
            </Box>

            <Box
              component="button"
              type="button"
              data-uia="billboard-more-info"
              data-testid="hero-info-button"
              className="netflix-home-action netflix-home-action-info"
              onClick={handleMoreInfo}
            >
              <InfoIcon />
              <span>Altre info</span>
            </Box>
          </Box>

          <Box
            className="netflix-home-callouts"
            data-uia="billboard-callouts"
          >
            {callouts.map((text, index) => (
              <Box
                className="netflix-home-callout"
                data-uia="billboard-callout"
                key={`${text}-${index}`}
              >
                <span className="netflix-home-callout-mark">
                  {/top\s*10/i.test(text)
                    ? "10"
                    : index === 0
                    ? "◢"
                    : "N"}
                </span>
                <span>{text}</span>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
    </Box>
   </div>
  );
}
