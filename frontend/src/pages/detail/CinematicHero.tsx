// @ts-nocheck
/** Hero della scheda: sfondo TMDB con Ken Burns, trailer muto in loop, logo, info, azioni e crediti. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import TrailerPlayer from "src/components/TrailerPlayer";
import { directTrailerUrl } from "./detailUtils";
import { hiResTmdb } from "./imageQuality";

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

function clock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const PlayIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>
);
const PlusIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
const CheckIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
const LikeIcon = ({ filled }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M7 10v11H3V10zM7 10l4-7c1.7 0 2.6 1 2.3 2.7L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7.6A2.5 2.5 0 0 1 17.3 21H7" /></svg>
);
const MutedIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10zM17 9l4 6M21 9l-4 6" /></svg>
);
const SoundIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /></svg>
);
const StarIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="#F5C518" /></svg>
);

export default function CinematicHero({ data, extras, inList, liked, onPlay, onToggleList, onToggleLike, paused }) {
  const {
    isTV, title, overview, year, genres, certification, seasonsCount, runtimeMinutes,
    logoUrl, backdropUrls, trailerUrl, hasRealProgress, progressPercent, progressItem,
    season, episode,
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
  const trailer = directTrailerUrl(trailerUrl);
  const [trailerOn, setTrailerOn] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [muted, setMuted] = useState(true);
  // Callback stabili: TrailerPlayer ricrea il flusso HLS se cambiano.
  const onTrailerPlaying = useCallback(() => setTrailerVisible(true), []);
  const onTrailerError = useCallback(() => { setTrailerVisible(false); setTrailerOn(false); }, []);
  useEffect(() => {
    setTrailerOn(false);
    setTrailerVisible(false);
    setMuted(true);
    if (!trailer || prefersReducedMotion()) return undefined;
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
    if (genres?.length) parts.push(genres.slice(0, 3).join(", "));
    return parts;
  }, [year, isTV, seasonsCount, runtimeMinutes, genres]);

  const credits = [
    extras.cast.length ? { label: "Cast", value: extras.cast.join(", ") } : null,
    extras.directors.length ? { label: isTV ? "Ideata da" : "Regia", value: extras.directors.join(", ") } : null,
    extras.novel.length ? { label: "Dal romanzo di", value: extras.novel.join(", ") } : null,
    extras.loaded ? { label: "Audio", value: extras.audio.join(", ") } : null,
    extras.loaded ? { label: "Sottotitoli", value: extras.subtitles.join(", ") } : null,
  ].filter(Boolean);

  const resume = hasRealProgress;
  const playLabel = resume ? "Riprendi" : "Riproduci";
  const resumeDetail = resume
    ? (isTV ? "S" + season + ":E" + episode + " · " : "") + clock(progressItem?.progress)
    : "";
  const showLogo = !!logo && !logoFailed;

  return (
    <section className="dc-hero" aria-label={title} data-testid="detail-hero">
      <div className="dc-hero__media" aria-hidden="true">
        {backdrop ? (
          <img
            key={backdrop}
            className={"dc-hero__backdrop dc-kb" + (backdropReady ? " is-ready" : "")}
            src={backdrop}
            alt=""
            decoding="async"
            fetchPriority="high"
            onLoad={(event) => {
              const img = event.currentTarget;
              if (img.naturalWidth && img.naturalWidth < 640) nextBackdrop();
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
              zoom={1.2}
              onPlaying={onTrailerPlaying}
              onError={onTrailerError}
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
            {showLogo ? (
              <img className="dc-hero__logo" src={logo} alt={title} decoding="async" onError={() => setLogoFailed(true)} />
            ) : (
              title
            )}
          </h1>

          <div className="dc-up dc-hero__meta" style={{ animationDelay: ".16s" }} data-testid="detail-meta">
            {extras.rating ? (
              <span className="dc-rating" aria-label={"Voto " + extras.rating + " su 10"}><StarIcon />{extras.rating}</span>
            ) : null}
            {meta.map((part, index) => (
              <span key={part} className="dc-meta-part">
                {index > 0 || extras.rating ? <span className="dc-dot" aria-hidden="true">•</span> : null}
                {part}
              </span>
            ))}
            {certification ? <span className="dc-glass dc-chip">{certification}</span> : null}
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
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={expanded ? "is-up" : ""}><path d="M6 9l6 6 6-6" /></svg>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="dc-up dc-hero__actions" style={{ animationDelay: ".28s" }}>
            <button type="button" className="dc-play" onClick={onPlay} data-testid="detail-play">
              <PlayIcon />
              {playLabel}
              {resumeDetail ? <span className="dc-play__time">{resumeDetail}</span> : null}
              {resume ? <span className="dc-play__bar" aria-hidden="true" style={{ width: Math.max(4, progressPercent) + "%" }} /> : null}
            </button>
            <button
              type="button"
              className={"dc-glass dc-pill" + (inList ? " is-on" : "")}
              aria-pressed={inList}
              onClick={onToggleList}
              data-testid="detail-list"
            >
              {inList ? <CheckIcon /> : <PlusIcon />}La mia lista
            </button>
            <button
              type="button"
              className={"dc-glass dc-round" + (liked ? " is-on" : "")}
              aria-label={liked ? "Ti piace" : "Mi piace"}
              aria-pressed={liked}
              onClick={onToggleLike}
              data-testid="detail-like"
            >
              <LikeIcon filled={liked} />
            </button>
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
    </section>
  );
}
