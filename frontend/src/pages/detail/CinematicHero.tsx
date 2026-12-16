// @ts-nocheck
/** Hero della scheda: sfondo TMDB con Ken Burns, trailer muto in loop, logo, info, azioni e crediti. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ThumbUpRoundedIcon from "@mui/icons-material/ThumbUpRounded";
import ThumbUpOffAltRoundedIcon from "@mui/icons-material/ThumbUpOffAltRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import VolumeUpRoundedIcon from "@mui/icons-material/VolumeUpRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import MovieRoundedIcon from "@mui/icons-material/MovieRounded";
import { isRecentlyAdded } from "src/utils/recentlyAdded";
import { italianGenreNames } from "src/utils/genres";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import TrailerPlayer from "src/components/TrailerPlayer";
import { youTubeKey } from "src/components/YouTubeTrailer";

import { directTrailerUrl } from "./detailUtils";
import { hiResTmdb, tmdbLogoSrcSet, tmdbSrcSet } from "./imageQuality";
import { autoplayAllowed } from "src/utils/videoBudget";
import "src/components/hero-fallback.css";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import DownloadButton from "src/components/DownloadButton";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED, formatAvailableAt } from "src/utils/premiumAccess";

function runtimeLabel(minutes) {
  const value = Number(minutes || 0);
  if (!value) return "";
  const h = Math.floor(value / 60);
  const m = value % 60;
  if (!h) return m + " min";
  return m ? h + " h " + m + " min" : h + " h";
}

function seasonsLabel(count) {
  const value = Number(count || 0);
  if (!value) return "";
  return value === 1 ? "1 stagione" : value + " stagioni";
}


const PlusIcon = () => <AddRoundedIcon sx={{ fontSize: 26 }} />;
const CheckIcon = () => <CheckRoundedIcon sx={{ fontSize: 26 }} />;
const LikeIcon = ({ filled }) => (filled ? <ThumbUpRoundedIcon sx={{ fontSize: 23 }} /> : <ThumbUpOffAltRoundedIcon sx={{ fontSize: 23 }} />);
const MutedIcon = () => <VolumeOffRoundedIcon sx={{ fontSize: 22 }} />;
const SoundIcon = () => <VolumeUpRoundedIcon sx={{ fontSize: 22 }} />;
const StarIcon = () => <StarRoundedIcon sx={{ fontSize: 22, color: "#F5C518" }} />;

export default function CinematicHero({ data, extras, inList, liked, onWatch, onToggleList, onToggleLike, paused, qualityHeight, addedAt, episodesCount, playback, onTrailer, earlyUntil, earlyActive, earlyLocked, download }) {
  const {
    isTV, title, overview, year, genres, certification, seasonsCount, runtimeMinutes,
    logoUrl, backdropUrls, trailerUrl, youtubeTrailerKey,
  } = data;

  // Sfondo: si scorre la lista di candidati finche' una immagine carica davvero.
  const [backdropIndex, setBackdropIndex] = useState(0);
  const [backdropReady, setBackdropReady] = useState(false);
  // Sempre la versione originale delle immagini TMDB (niente w780/w1280 sgranati).
  const backdrops = useMemo(() => {
    const seen = new Set();
    return (backdropUrls || []).map(hiResTmdb).filter((url) => {
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    });
  }, [backdropUrls]);
  const backdropKey = backdrops.join("|");
  useEffect(() => { setBackdropIndex(0); setBackdropReady(false); }, [backdropKey]);
  const backdrop = backdrops[backdropIndex] || null;
  const nextBackdrop = () => setBackdropIndex((index) => index + 1);

  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setLogoFailed(false), [logoUrl]);
  const logo = hiResTmdb(logoUrl);
  const [logoLoaded, setLogoLoaded] = useState(false);
  useEffect(() => setLogoLoaded(false), [logo]);
  // Il voto arriva gia' con i dati del titolo: compare subito, senza spostare il resto.
  const voteAverage = Number(data.detail?.vote_average || 0);
  const voteCount = Number(data.detail?.vote_count || 0);
  const rating = extras.rating || (voteAverage > 0 && voteCount >= 5 ? voteAverage.toFixed(1).replace(".", ",") : "");

  // Descrizione: massimo 4 righe, con "Mostra tutto" solo se il testo e' piu' lungo.
  const overviewRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => setExpanded(false), [overview]);
  useLayoutEffect(() => {
    const node = overviewRef.current;
    if (!node) return undefined;
    const measure = () => {
      if (expanded) return;
      setOverflowing(node.scrollHeight - node.clientHeight > 2);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [overview, expanded]);

  // Trailer di sfondo: parte muto dopo 2 s, il pulsante in alto attiva l'audio.
  const trailer = directTrailerUrl(trailerUrl) || youTubeKey(youtubeTrailerKey);
  const [trailerOn, setTrailerOn] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [muted, setMuted] = useState(true);
  // Callback stabili: TrailerPlayer ricrea il flusso HLS se cambiano.
  const onTrailerPlaying = useCallback(() => setTrailerVisible(true), []);
  const onTrailerError = useCallback(() => { setTrailerVisible(false); setTrailerOn(false); }, []);
  // Dopo due passaggi il trailer lascia di nuovo lo sfondo (resta nella sezione «Trailer e video»).
  const onTrailerEnded = useCallback(() => { setTrailerVisible(false); setTrailerOn(false); }, []);
  useEffect(() => {
    setTrailerOn(false);
    setTrailerVisible(false);
    setMuted(true);
    if (!trailer || !autoplayAllowed()) return undefined;
    const timer = window.setTimeout(() => setTrailerOn(true), 2000);
    return () => window.clearTimeout(timer);
  }, [trailer]);

  // Quando parte un video nella sezione sotto, il trailer di sfondo si ferma e torna muto.
  useEffect(() => {
    if (!paused) return;
    setTrailerVisible(false);
    setMuted(true);
  }, [paused]);

  const meta = useMemo(() => {
    const parts = [];
    if (year) parts.push(String(year));
    const length = isTV ? seasonsLabel(seasonsCount) : runtimeLabel(runtimeMinutes);
    if (length) parts.push(length);
    if (isTV && episodesCount) parts.push(episodesCount === 1 ? "1 episodio" : episodesCount + " episodi");
    return parts;
  }, [year, isTV, seasonsCount, runtimeMinutes, episodesCount]);

  const credits = [
    italianGenreNames(genres, isTV ? "tv" : "movie").length ? { label: "Generi", value: italianGenreNames(genres, isTV ? "tv" : "movie").slice(0, 4).join(", ") } : null,
    extras.cast.length ? { label: "Cast", value: extras.cast.join(", ") } : null,
    extras.directors.length ? { label: isTV ? "Ideata da" : "Regia", value: extras.directors.join(", ") } : null,
    extras.novel.length ? { label: "Dal romanzo di", value: extras.novel.join(", ") } : null,
    extras.loaded ? { label: "Audio", value: extras.audio.join(", ") } : null,
    extras.loaded ? { label: "Sottotitoli", value: extras.subtitles.join(", ") } : null,
  ].filter((row) => row && row.value);

  const showLogo = !!logo && !logoFailed;
  const quality = Number(qualityHeight || 0) >= 2160 ? "4K UHD" : Number(qualityHeight || 0) > 0 ? qualityHeight + "p" : "";
  const recentlyAdded = isRecentlyAdded(addedAt);
  const resume = !!playback?.resumeValid;
  const playSubtitle = isTV
    ? "Stagione " + (playback?.season || 1) + " · E" + (playback?.episode || 1) +
      (resume && data.episodeTitle ? " — " + data.episodeTitle : "")
    : [runtimeLabel(runtimeMinutes), quality].filter(Boolean).join(" · ");

  return (
    <section className="dc-hero" aria-label={title} data-testid="detail-hero">
      <div className="dc-hero__media" aria-hidden="true">
        <div className="dg-hero-placeholder" data-letter={(title || "D").trim().charAt(0).toUpperCase()} />
        {backdrop ? (
          <img
            key={backdrop}
            className={"dc-hero__backdrop" + (backdropReady ? " is-ready" : "")}
            src={backdrop}
            srcSet={tmdbSrcSet(backdrop)}
            sizes="100vw"
            alt=""
            decoding="async"
            fetchPriority="high"
            onLoad={(event) => {
              const img = event.currentTarget;
              // Immagine piccola: si prova la successiva solo se esiste; l'ultima
              // candidata (spesso il poster) si accetta com'e', meglio del nero.
              if (img.naturalWidth && img.naturalWidth < 640 && backdropIndex < backdrops.length - 1) nextBackdrop();
              else setBackdropReady(true);
            }}
            onError={nextBackdrop}
          />
        ) : null}
        {trailerOn && !paused ? (
          <div className={"dc-hero__trailer" + (trailerVisible ? " is-visible" : "")}>
            <TrailerPlayer
              videoKey={trailer}
              muted={muted}
              playing
              loop
              zoom={1}
              onPlaying={onTrailerPlaying}
              onError={onTrailerError}
              onEnded={onTrailerEnded}
            />
          </div>
        ) : null}
        <div className="dc-hero__glow" />
        <div className="dc-hero__shade" />
      </div>

      {trailerVisible ? (
        <button
          type="button"
          className="dc-glass dc-hero__mute"
          aria-label={muted ? "Attiva audio del trailer" : "Disattiva audio del trailer"}
          aria-pressed={!muted}
          onClick={() => setMuted((value) => !value)}
          data-testid="detail-trailer-mute"
        >
          {muted ? <MutedIcon /> : <SoundIcon />}
        </button>
      ) : null}

      <div className="dc-hero__grid">
        <div className="dc-hero__main">
          <div className="dc-up dc-hero__tags" style={{ animationDelay: ".05s" }}>
            {inList ? (
              <span className="dc-badge" data-testid="detail-in-list-badge"><span className="dc-badge__dot" />NELLA TUA LISTA</span>
            ) : null}
            <span className="dc-kind">{isTV ? "SERIE TV" : "FILM"}</span>
          </div>

          <h1 className="dc-up dc-hero__title" style={{ animationDelay: ".1s" }}>
            {showLogo && logoLoaded ? (
              <img
                className="dc-hero__logo is-ready dg-hero-layer-in"
                src={logo}
                srcSet={tmdbLogoSrcSet(logo)}
                sizes="(max-width: 700px) 70vw, 520px"
                alt={title}
                decoding="async"
                fetchPriority="high"
              />
            ) : (
              <span className="dc-hero__title-text">{title}</span>
            )}
            {showLogo && !logoLoaded ? (
              <img
                src={logo}
                srcSet={tmdbLogoSrcSet(logo)}
                sizes="(max-width: 700px) 70vw, 520px"
                alt=""
                aria-hidden="true"
                decoding="async"
                fetchPriority="high"
                style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
                onLoad={() => setLogoLoaded(true)}
                onError={() => setLogoFailed(true)}
              />
            ) : null}
          </h1>

          <div className="dc-up dc-hero__meta" style={{ animationDelay: ".16s" }} data-testid="detail-meta">
            {rating ? (
              <span className="dc-rating" aria-label={"Voto " + rating + " su 10"}><StarIcon />{rating}</span>
            ) : null}
            {meta.map((part, index) => (
              <span key={part} className="dc-meta-part">
                {index > 0 || rating ? <span className="dc-dot" aria-hidden="true">•</span> : null}
                {part}
              </span>
            ))}
            {certification ? <span className="dc-glass dc-chip">{certification}</span> : null}
            {quality ? <span className="dc-chip dc-chip--quality">{quality}</span> : null}
            {recentlyAdded ? <span className="dc-chip dc-chip--new">● Appena aggiunto</span> : null}
            {earlyActive ? (
              <span className="dc-chip dc-chip--early" data-testid="detail-early-badge">
                {EARLY_LABEL_UNLIMITED}
              </span>
            ) : null}
          </div>

          {overview ? (
            <div className="dc-up dc-hero__about" style={{ animationDelay: ".22s" }}>
              <p
                ref={overviewRef}
                id="dc-overview"
                className={"dc-hero__overview" + (expanded ? " is-expanded" : "")}
                data-testid="detail-overview"
              >
                {overview}
              </p>
              {overflowing || expanded ? (
                <button
                  type="button"
                  className="dc-more"
                  aria-expanded={expanded}
                  aria-controls="dc-overview"
                  onClick={() => setExpanded((value) => !value)}
                  data-testid="detail-overview-toggle"
                >
                  {expanded ? "Mostra meno" : "Mostra tutto"}
                  <ExpandMoreRoundedIcon className={expanded ? "is-up" : ""} sx={{ fontSize: 20 }} />
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="dc-up dc-hero__actions" style={{ animationDelay: ".28s" }}>
            {onWatch ? (
              <button type="button" className={"dc-play dc-play--big" + (earlyLocked ? " dc-play--early" : "")}
                onClick={onWatch} data-testid="detail-watch"
                aria-label={earlyLocked
                  ? `${EARLY_LABEL_UNLIMITED} con Unlimited: ${title} per il tuo piano ${EARLY_LABEL_AFTER.toLowerCase()}, ${formatAvailableAt(earlyUntil)}. Passa a Unlimited per guardarlo ora`
                  : (resume ? "Riprendi " : "Riproduci ") + title + (playSubtitle ? ", " + playSubtitle : "")}>
                {earlyLocked
                  ? <LockRoundedIcon sx={{ fontSize: 28 }} aria-hidden="true" />
                  : <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z" fill="currentColor" /></svg>}
                <span className="dc-play__text">
                  <span className="dc-play__label">{earlyLocked ? "Guarda ora con Unlimited" : resume ? "Riprendi" : "Riproduci"}</span>
                  <span className="dc-play__sub">
                    {earlyLocked
                      ? `${EARLY_LABEL_AFTER} · per te ${formatAvailableAt(earlyUntil)}`
                      : playSubtitle}
                  </span>
                </span>
                {resume && !earlyLocked && data.progressPercent > 0 ? (
                  <span className="dc-play__bar" aria-hidden="true" style={{ width: Math.min(100, data.progressPercent) + "%" }} />
                ) : null}
              </button>
            ) : null}
            {download ? (
              <DownloadButton
                mediaType={download.mediaType}
                tmdbId={download.tmdbId}
                season={download.season}
                episode={download.episode}
                title={title}
                earlyUntil={earlyUntil}
                variant="hero"
              />
            ) : null}
            <button
              type="button"
              className={"dc-list-btn" + (inList ? " is-on" : "")}
              aria-pressed={inList}
              onClick={onToggleList}
              data-testid="detail-list"
            >
              {inList ? <CheckIcon /> : <PlusIcon />}{inList ? "In lista" : "La mia lista"}
            </button>
            <div className="dc-hero__icon-actions">
              <button
                type="button"
                className={"dc-icon-action" + (liked ? " is-on" : "")}
                aria-label={liked ? "Ti piace" : "Mi piace"}
                aria-pressed={liked}
                onClick={onToggleLike}
                data-testid="detail-like"
              >
                <LikeIcon filled={liked} /><span>Mi piace</span>
              </button>
              {onTrailer ? (
                <button type="button" className="dc-icon-action" onClick={onTrailer} data-testid="detail-trailer-action">
                  <MovieRoundedIcon sx={{ fontSize: 23 }} /><span>Trailer</span>
                </button>
              ) : null}
            </div>
          </div>
          {credits.length ? (
          <dl className="dc-up dc-hero__credits" style={{ animationDelay: ".34s" }} data-testid="detail-credits">
            {credits.map((row) => (
              <div key={row.label}>
                <dt>{row.label}:</dt> <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        </div>
      </div>
    </section>
  );
}
