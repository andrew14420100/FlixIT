// @ts-nocheck
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./NetflixMiniModalExact.css";
import "./FlixitPosterCards.css";
import "./coming.css";
import RecentlyAddedBadge from "./RecentlyAddedBadge";
import { isRecentlyAdded, parseAddedAt, RECENTLY_ADDED_DAYS } from "src/utils/recentlyAdded";
import { badgedCoverUrl } from "src/utils/compositeArtwork";
import { EARLY_BADGE_LABEL, EARLY_LABEL_UNLIMITED, isEarlyAccessActive } from "src/utils/premiumAccess";

interface Props {
  imageUrl?: string | null;
  fallbackImageUrl?: string | null;
  imageCandidates?: Array<string | null | undefined>;
  embeddedTitleTreatment?: boolean;
  title?: string;
  href?: string;
  onClick?: any;
  onMouseEnter?: any;
  onMouseLeave?: any;
  onFocus?: any;
  onBlur?: any;
  watch?: any;
  testId?: string;
  portrait?: boolean;
  titleOverlay?: { logo?: string | null; title?: string } | null;
  comingBadge?: string | null;
  comingLogo?: string | null;
  /** Data di ingresso nel catalogo: entro 14 giorni mostra «Appena aggiunto». */
  addedAt?: string | null;
  /** Fine accesso anticipato Unlimited (ISO): badge oro finché è attivo. */
  earlyUntil?: string | null;
  heightLabel?: number;
  mark?: any;
  /** Didascalia sotto il poster: anno · tipo · piattaforma (il titolo è già la prop title). */
  captionMeta?: string | null;
  showCaption?: boolean;
}

function uniqueCandidates(values: Array<string | null | undefined>) {
  const seen = new Set<string>();
  return values.filter((value): value is string => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

// Poster TMDB: stessa immagine in piu' dimensioni (il browser sceglie quella giusta
// per lo schermo) e una versione minuscola (w92) usata come anteprima sfocata.
const TMDB_SIZED = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|original)(\/.+)$/i;
const POSTER_WIDTHS = ["w185", "w342", "w500", "w780"];
// Telefono: locandine grandi, ~42vw fino a 212 px (styles/mobile-dg.css, .dgr__item).
const POSTER_SIZES = "(max-width: 899px) 230px, (min-width: 1400px) 18vw, (min-width: 1100px) 22vw, (min-width: 900px) 26vw, (min-width: 600px) 32vw, 44vw";

function tmdbSized(url: any, size: string) {
  const match = TMDB_SIZED.exec(String(url || ""));
  return match ? match[1] + size + match[3] : null;
}

const NetflixStandardCard = forwardRef<HTMLDivElement, Props>(function NetflixStandardCard(
  {
    imageUrl,
    fallbackImageUrl,
    imageCandidates = [],
    embeddedTitleTreatment = false,
    title = "",
    href = "#",
    onClick,
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    watch,
    testId,
    portrait = false,
    titleOverlay = null,
    comingBadge = null,
    comingLogo = null,
    addedAt = null,
    earlyUntil = null,
    heightLabel,
    mark = null,
    captionMeta = null,
    showCaption = true,
  },
  ref
) {
  const candidates = useMemo(
    () => uniqueCandidates([imageUrl, ...imageCandidates, fallbackImageUrl]),
    [imageUrl, imageCandidates, fallbackImageUrl]
  );
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  // Copertine senza titolo stampato: la copertina si mostra solo insieme al suo logo
  // (al massimo 1,5 s di attesa), cosi' non compare prima "vuota" e poi cambia.
  const overlayLogo = titleOverlay?.logo || null;
  const [logoState, setLogoState] = useState("idle");
  useEffect(() => { setLogoState("idle"); }, [overlayLogo]);
  useEffect(() => {
    if (!loaded || !overlayLogo || logoState !== "idle") return undefined;
    const timer = window.setTimeout(() => setLogoState("timeout"), 1500);
    return () => window.clearTimeout(timer);
  }, [loaded, overlayLogo, logoState]);
  const shown = loaded && (!overlayLogo || logoState !== "idle");
  const imgRef = useRef<HTMLImageElement>(null);

  // Caricamento affidabile: invece del lazy-loading del browser (che dentro le righe
  // scorrevoli a volte non parte e lascia la copertina sfocata) l'immagine si attiva
  // quando la card arriva a 800 px dallo schermo, poi si scarica subito.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  const setRootRef = useCallback((node: HTMLDivElement | null) => {
    rootRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as any).current = node;
  }, [ref]);
  useEffect(() => {
    if (near) return;
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "800px 800px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near]);

  const candidatesKey = candidates.join("|");
  useEffect(() => {
    setCandidateIndex(0);
  }, [candidatesKey]);

  const src = candidates[candidateIndex] || null;

  // Badge «Appena aggiunto» dentro l'immagine copertina (composita canvas,
  // cache per copertina): si genera solo quando la card è vicino allo
  // schermo. Overlay HTML solo se la generazione è impossibile (CORS).
  // Scaduti i 14 giorni si torna alla copertina normale.
  const [recent, setRecent] = useState(() => isRecentlyAdded(addedAt));
  useEffect(() => {
    setRecent(isRecentlyAdded(addedAt));
    const added = parseAddedAt(addedAt);
    if (added === null) return undefined;
    const msLeft = added + RECENTLY_ADDED_DAYS * 24 * 60 * 60 * 1000 - Date.now();
    if (msLeft <= 0) return undefined;
    const timer = window.setTimeout(() => setRecent(false), Math.min(msLeft, 2147483647));
    return () => window.clearTimeout(timer);
  }, [addedAt]);
  // Gerarchia badge: la qualità reale è l'informazione principale, la
  // novità è secondaria. In anteprima Unlimited il badge breve «Solo
  // Unlimited» sostituisce «Appena aggiunto»: mai entrambi sulla card.
  const earlyActive = isEarlyAccessActive(earlyUntil);
  const showRecent = recent && !earlyActive;
  const [badgedSrc, setBadgedSrc] = useState(null);
  const [badgeFailed, setBadgeFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setBadgedSrc(null);
    setBadgeFailed(false);
    if (near && showRecent && src) {
      const source = tmdbSized(src, portrait ? "w500" : "w780") || src;
      badgedCoverUrl(source, portrait, !!comingBadge).then((url) => {
        if (cancelled) return;
        if (url) setBadgedSrc(url);
        else setBadgeFailed(true);
      });
    }
    return () => { cancelled = true; };
  }, [near, showRecent, src, portrait, comingBadge]);

  useEffect(() => {
    const img = imgRef.current;
    setLoaded(!!(img && img.complete && img.naturalWidth > 0));
  }, [src, near]);

  // Finita la dissolvenza, l'anteprima sfocata si toglie del tutto: cosi' non pesa
  // sul ridisegno durante l'hover.
  const [blurDone, setBlurDone] = useState(false);
  useEffect(() => {
    if (!shown) {
      setBlurDone(false);
      return;
    }
    const timer = window.setTimeout(() => setBlurDone(true), 500);
    return () => window.clearTimeout(timer);
  }, [shown]);

  if (!src || !embeddedTitleTreatment) return null;

  const placeholder = portrait ? tmdbSized(src, "w92") : null;
  const srcSet = portrait && tmdbSized(src, "w185")
    ? POSTER_WIDTHS.map((width) => tmdbSized(src, width) + " " + width.slice(1) + "w").join(", ")
    : undefined;
  const percent = Math.max(0, Math.min(100, Number(watch?.percent || 0)));

  return (
    <div
      ref={setRootRef}
      className={"netflix-standard-card-root flixit-mobile-poster" + (portrait ? " is-portrait" : "") + (showCaption && title ? " has-caption" : "")}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      data-testid={testId}
    >
      <a
        href={href}
        aria-label={title + (showRecent ? ", appena aggiunto" : "")
          + (earlyActive ? ", " + EARLY_LABEL_UNLIMITED.toLowerCase() : "")}
        data-uia="standard-card"
        className="netflix-standard-card-link"
        onClick={onClick}
      >
        <div className="netflix-standard-card-frame">
          <div
            className="netflix-standard-card-image-wrap"
            style={{ position: "relative", overflow: "hidden" }}
          >
            {near && placeholder && !blurDone ? (
              <div
                className="netflix-standard-card-blur"
                aria-hidden="true"
                style={{ backgroundImage: "url(" + placeholder + ")" }}
              />
            ) : null}
            <img
              ref={imgRef}
              src={near ? (badgedSrc || src) : undefined}
              srcSet={near && !badgedSrc ? srcSet : undefined}
              sizes={near && srcSet ? POSTER_SIZES : undefined}
              alt=""
              width={portrait ? 500 : 342}
              height={portrait ? 750 : 192}
              loading="eager"
              fetchPriority="auto"
              decoding="async"
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => {
                setLoaded(false);
                setCandidateIndex((index) => index + 1);
              }}
              className={"standard-card tracked-card netflix-standard-card-image" + (shown ? " is-loaded" : "")}
            />

            {titleOverlay && near ? (
              <div className={"netflix-standard-card-title-overlay" + (shown ? " is-ready" : "")} aria-hidden="true">
                {titleOverlay.logo && logoState !== "error" ? (
                  <img src={titleOverlay.logo} alt="" decoding="async" loading="eager" draggable={false} onLoad={() => setLogoState("ok")} onError={() => setLogoState("error")} />
                ) : (
                  <span>{titleOverlay.title}</span>
                )}
              </div>
            ) : null}

            {comingBadge ? (
              <div className="dg-coming-badge" aria-label={"In arrivo: " + comingBadge}>
                {comingLogo ? <img src={comingLogo} alt="" decoding="async" draggable={false} /> : null}
                <span>{comingBadge}</span>
              </div>
            ) : null}

            {showRecent && badgeFailed ? (
              <RecentlyAddedBadge addedAt={addedAt} stacked={!!comingBadge} />
            ) : null}

            {earlyActive ? (
              <span
                className={"dg-early-badge" + (comingBadge ? " is-stacked" : "")}
                data-testid="early-access-badge"
                title={EARLY_LABEL_UNLIMITED}
              >
                {EARLY_BADGE_LABEL}
              </span>
            ) : null}

            {mark}
            {heightLabel ? (
              <span className="dg-uhd" data-testid="quality-badge" title="Risoluzione massima disponibile">
                {heightLabel === 2160 ? <><b>4K</b><small>UHD</small></> : heightLabel + "p"}
              </span>
            ) : null}
            {watch && percent > 0 && (
              <>
              <div className="resume-glass">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6 3v18l15-9z"/></svg>
                {watch.season && watch.episode ? "S" + watch.season + " E" + watch.episode + " · " : ""}
                {Math.max(1, Math.ceil((watch.duration - watch.progress) / 60))} min rimasti
              </div>
              <div className="netflix-standard-card-progress-track" aria-hidden="true">
                <div className="netflix-standard-card-progress-value" style={{ width: percent + "%" }} />
              </div>
              </>
            )}
          </div>
        </div>
        {showCaption && title ? (
          <span className="dg-card-caption" data-testid="card-caption">
            <span className="dg-card-caption__title">{title}</span>
            {captionMeta ? <span className="dg-card-caption__meta">{captionMeta}</span> : null}
          </span>
        ) : null}
      </a>
    </div>
  );
});

export default NetflixStandardCard;
