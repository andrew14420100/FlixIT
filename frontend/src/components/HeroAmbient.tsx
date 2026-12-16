// @ts-nocheck
/**
 * Luce ambientale dell'hero, come i LED dietro un monitor: alone colorato
 * intorno alla copertina che segue i colori del trailer in riproduzione.
 *
 * - Trailer diretto (<video>): campiona i bordi del frame su un canvas
 *   48×27 ogni ~350 ms (throttled, solo con hero visibile e scheda attiva)
 *   e mescola i colori nuovi con i precedenti: l'alone segue il trailer
 *   in modo vivo ma senza scatti.
 * - Trailer YouTube (iframe non campionabile), video tainted da CORS,
 *   trailer finito o assente: colori dal contenuto (copertina/backdrop)
 *   con deriva animata più evidente mentre il trailer è in riproduzione.
 * - prefers-reduced-motion / risparmio dati: alone statico, niente
 *   campionamento continuo né deriva animata.
 */
import { useEffect, useRef, useState } from "react";
import { AMBIENT_FALLBACK, rgbCss, sampleEdgeColors } from "src/utils/ambientColor";
import { prefersReducedMotion, saveDataMode } from "src/utils/videoBudget";
import "./hero-ambient.css";

const SAMPLE_MS = 350;

/** Mescola i colori campionati con quelli mostrati: LED vivo, niente salti. */
function blendColors(current, next, weight = 0.55) {
  const mix = (a, b) => ({
    r: a.r + (b.r - a.r) * weight,
    g: a.g + (b.g - a.g) * weight,
    b: a.b + (b.b - a.b) * weight,
  });
  return {
    left: mix(current.left, next.left),
    right: mix(current.right, next.right),
    top: mix(current.top, next.top),
    bottom: mix(current.bottom, next.bottom),
  };
}

/** Per i colori basta la copia piccola TMDB: arriva subito, niente attesa. */
function sampleSrc(src) {
  return String(src || "").replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)\//i, "$1w185/");
}

export default function HeroAmbient({ active = false, fallbackImage = null, variant = "desktop" }) {
  const rootRef = useRef(null);
  const [colors, setColors] = useState(AMBIENT_FALLBACK);
  const [live, setLive] = useState(false);
  const staticOnly = prefersReducedMotion() || saveDataMode();

  // Colori dal backdrop: fallback sempre disponibile, anche senza trailer.
  useEffect(() => {
    if (!fallbackImage) return undefined;
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      if (cancelled) return;
      const sampled = sampleEdgeColors(image);
      if (sampled) setColors((current) => (live ? current : blendColors(current, sampled, 0.8)));
    };
    image.src = sampleSrc(fallbackImage);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallbackImage]);

  // Campionamento del trailer diretto mentre è in riproduzione.
  useEffect(() => {
    if (!active || staticOnly) {
      setLive(false);
      return undefined;
    }
    let timer = 0;
    let inView = true;
    let tainted = false;
    const host = rootRef.current?.parentElement;
    const observer = host && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([entry]) => { inView = !!entry?.isIntersecting; }, { threshold: 0.05 })
      : null;
    if (observer && host) observer.observe(host);

    const tick = () => {
      timer = window.setTimeout(tick, SAMPLE_MS);
      if (tainted || !inView || document.visibilityState === "hidden") return;
      const video = host?.querySelector("video");
      if (!video || video.paused || video.readyState < 2 || !video.videoWidth) {
        setLive(false);
        return;
      }
      const sampled = sampleEdgeColors(video);
      if (!sampled) {
        // CDN senza CORS: canvas tainted, resta il fallback dal backdrop.
        tainted = true;
        setLive(false);
        return;
      }
      setLive(true);
      setColors((current) => blendColors(current, sampled));
    };
    tick();
    return () => {
      window.clearTimeout(timer);
      if (observer) observer.disconnect();
    };
  }, [active, staticOnly]);

  const blob = (color, className) => (
    <span
      aria-hidden="true"
      className={`dg-ambient__blob ${className}`}
      style={{ backgroundColor: rgbCss(color, 0.85) }}
    />
  );

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-testid="hero-ambient"
      data-live={live ? "true" : "false"}
      data-active={active ? "true" : "false"}
      className={`dg-ambient dg-ambient--${variant}${live ? " is-live" : ""}${active ? " is-active" : ""}`}
    >
      {blob(colors.left, "dg-ambient__blob--left")}
      {blob(colors.right, "dg-ambient__blob--right")}
      {blob(colors.top, "dg-ambient__blob--top")}
      {blob(colors.bottom, "dg-ambient__blob--bottom")}
    </div>
  );
}
