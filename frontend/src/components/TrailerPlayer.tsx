// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import type Hls from "hls.js";
import useResolvedTrailer from "src/hooks/useResolvedTrailer";
import YouTubeTrailer, { isYouTubeKey } from "src/components/YouTubeTrailer";
import { claimPlayback, pageSettled, prefersNativeHls } from "src/utils/videoBudget";

import loadHls from "src/utils/loadHls";

interface Props {
  videoKey: string;
  muted?: boolean;
  playing?: boolean;
  loop?: boolean;
  zoom?: number;
  onEnded?: () => void;
  onPlaying?: () => void;
  onError?: (code: number) => void;
}

function isDirectUrl(value: string) {
  return /^https?:\/\//i.test(value || "") || String(value || "").startsWith("/");
}

function isHlsUrl(value: string) {
  return /\.m3u8(?:$|[?#])/i.test(value || "") || /\/hls\//i.test(value || "");
}

function routeIdentity() {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/\/browse\/(movie|tv)\/(\d+)/i);
  return match
    ? { mediaType: match[1].toLowerCase(), id: Number(match[2]) }
    : null;
}

/**
 * Unified trailer player.
 * Trailer diretti MP4/HLS. Partono a pagina pronta, si fermano fuori vista, uno alla volta.
 */
export default function TrailerPlayer(props: Props) {
  // Trailer ufficiale YouTube (fallback quando non c'è un trailer diretto).
  if (isYouTubeKey(props.videoKey)) return <GatedYouTubeTrailer {...props} />;
  return <DirectTrailerPlayer {...props} />;
}

/**
 * Lettore ufficiale di YouTube come sfondo: si crea solo a pagina pronta e quando il trailer deve
 * partire (l'iframe porta con sé circa 1 MB di script), si mette in pausa fuori vista o a scheda nascosta.
 */
function GatedYouTubeTrailer(props: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [settledOk, setSettledOk] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden"
  );
  const [mounted, setMounted] = useState(false);
  const wanted = props.playing !== false && settledOk;

  useEffect(() => {
    let alive = true;
    pageSettled().then(() => { if (alive) setSettledOk(true); });
    return () => { alive = false; };
  }, []);
  useEffect(() => { if (wanted) setMounted(true); }, [wanted]);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), { threshold: 0.2 });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return (
    <div ref={boxRef} style={{ position: "absolute", inset: 0 }}>
      {mounted ? (
        <YouTubeTrailer
          {...props}
          playing={wanted && inView && pageVisible}
          zoom={Math.max(1.25, props.zoom || 1)}
        />
      ) : null}
    </div>
  );
}

/**
 * Qualità dei trailer di sfondo.
 * - "piena": il livello copre i pixel fisici della parte visibile (riquadro, copertura e zoom).
 *   Mai sotto la produzione 2.23.5; su schede e TV più nitido, ma sulla scheda circa il doppio dei dati.
 * - "bilanciata": come "piena", ma non oltre la qualità che la 2.23.5 mostrava (1484 px di larghezza):
 *   stessa nitidezza della produzione dove serviva di più, dati in linea con la produzione.
 */
const TRAILER_QUALITY: "piena" | "bilanciata" = "piena";
const BALANCED_MAX_WIDTH = 1484;

// Un trailer di sfondo gira al massimo due volte, poi torna l'immagine: dopo, guardarlo ancora è una scelta.
const MAX_PLAYS = 2;
// Se dopo tanto tempo non è partito nulla si smette di scaricare.
const START_TIMEOUT_MS = 20_000;

function DirectTrailerPlayer({
  videoKey,
  muted = true,
  playing = true,
  loop = true,
  zoom = 1.35,
  onEnded,
  onPlaying,
  onError,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const nativeUrlRef = useRef<string | null>(null);
  const startedRef = useRef(false);
  const loadingRef = useRef(false);
  const playsRef = useRef(0);
  const releaseRef = useRef<null | (() => void)>(null);
  const callbacks = useRef({ onEnded, onPlaying, onError });
  callbacks.current = { onEnded, onPlaying, onError };

  const propDirect = isDirectUrl(videoKey);
  const identity = useMemo(
    () => (propDirect ? null : routeIdentity()),
    [videoKey, propDirect]
  );
  const resolved = useResolvedTrailer(
    identity?.mediaType,
    identity?.id,
    !propDirect && !!identity
  );
  const playbackKey = propDirect ? videoKey : resolved.url;
  const direct = isDirectUrl(playbackKey || "");

  // Condizioni per scaricare e riprodurre: pagina pronta, riquadro visibile, scheda in primo piano,
  // nessun altro video in primo piano.
  const [settledOk, setSettledOk] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden"
  );
  const [yielded, setYielded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sourceReady, setSourceReady] = useState(false);
  const active = !!playing && settledOk && inView && pageVisible && !yielded && !failed;

  useEffect(() => {
    let alive = true;
    pageSettled().then(() => { if (alive) setSettledOk(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(!!entry?.isIntersecting),
      { threshold: 0.2 }
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [playbackKey, direct]);

  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const owner = useMemo(() => ({
    pause: () => setYielded(true),
    resume: () => setYielded(false),
  }), []);
  const release = () => {
    releaseRef.current?.();
    releaseRef.current = null;
    setYielded(false);
  };

  // Chi non deve più suonare (fermato, fuori vista, chiuso) lascia il posto al video precedente.
  useEffect(() => {
    if (!playing || !inView || failed) release();
  }, [playing, inView, failed]);
  useEffect(() => () => release(), []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !!muted;
  }, [muted]);

  // Preparazione del flusso, a pagina pronta: hls.js legge solo l'elenco delle qualità; i segmenti
  // video si scaricano quando il trailer deve davvero partire.
  useEffect(() => {
    setSourceReady(false);
    if (!direct || !playbackKey || !settledOk) return undefined;
    const video = videoRef.current;
    if (!video) return undefined;
    startedRef.current = false;
    loadingRef.current = false;
    playsRef.current = 0;
    setFailed(false);
    let cancelled = false;
    let hls: Hls | null = null;
    let resize: ResizeObserver | null = null;

    const fail = (code: number) => {
      if (cancelled) return;
      setFailed(true);
      callbacks.current.onError?.(code);
    };

    const cleanup = () => {
      cancelled = true;
      resize?.disconnect();
      hls?.destroy();
      if (hlsRef.current === hls) hlsRef.current = null;
      nativeUrlRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };

    if (!isHlsUrl(playbackKey) || prefersNativeHls(video)) {
      // HLS di sistema (Apple) o file MP4: l'indirizzo si assegna solo all'avvio.
      nativeUrlRef.current = playbackKey;
      setSourceReady(true);
      return cleanup;
    }

    loadHls().then((HlsClass) => {
      if (cancelled) return;
      if (!HlsClass.isSupported()) {
        nativeUrlRef.current = playbackKey;
        setSourceReady(true);
        return;
      }
      hls = new HlsClass({
        enableWorker: true,
        autoStartLoad: false,
        startLevel: -1,
        // Il tetto di qualità si calcola qui sotto sulla larghezza del riquadro (capToWidth).
        capLevelToPlayerSize: false,
        // Si parte direttamente dal livello del tetto (capToWidth), senza la prova di banda sul livello più
        // basso: i primi secondi non devono essere sfocati. Se la rete non regge, l'ABR scende.
        abrEwmaDefaultEstimate: 5_000_000,
        testBandwidth: false,
        maxBufferLength: 12,
        maxMaxBufferLength: 24,
        backBufferLength: 10,
        startFragPrefetch: false,
      });
      // Trailer: non si applica il limite di qualità del piano (playerQualityBootstrap.js).
      (hls as any).__dgTrailer = true;
      hlsRef.current = hls;
      const instance = hls;
      instance.on(HlsClass.Events.ERROR, (_event, data) => {
        if (!data?.fatal) return;
        if (/^manifest/i.test(String(data.details || ""))) return fail(404);
        if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR) {
          try { instance.startLoad(video.currentTime || -1); return; } catch {}
        }
        if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR) {
          try { instance.recoverMediaError(); return; } catch {}
        }
        fail(500);
      });
      // Qualità adatta alla larghezza del riquadro (densità di pixel fino a 2), non all'altezza: su un
      // telefono in verticale lo sfondo «cover» mostra solo il centro del video, e il 1080p scelto in
      // base all'altezza costerebbe il triplo dei dati senza vedersi. Sopra il tetto decide la rete.
      const capToWidth = () => {
        const levels = instance.levels || [];
        if (!levels.length) return;
        // Il video riempie il riquadro «a copertura» (object-fit: cover) e con lo zoom del componente:
        // in un riquadro alto e stretto (telefono in verticale) si vede solo il centro del video, quindi
        // conta anche l'altezza. Un livello va bene se i suoi pixel coprono quelli fisici mostrati
        // (densità fino a 2). Qualità prima dei dati: nessuna tolleranza.
        const box = boxRef.current || video;
        const w = box.clientWidth || 0, h = box.clientHeight || 0;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const covers = (level) => {
          const lw = level.width || 0, lh = level.height || 1;
          const shownWidth = Math.max(w, h * (lw / lh)) * (zoom || 1);
          return lw >= shownWidth * dpr;
        };
        let cap = -1;
        levels.forEach((level, index) => {
          if (covers(level) && (cap < 0 || (level.width || 0) <= (levels[cap].width || 0))) cap = index; // a pari larghezza, la variante con più bitrate
        });
        if (cap < 0) cap = levels.reduce((best, level, index) => ((level.width || 0) >= (levels[best].width || 0) ? index : best), 0);
        if (TRAILER_QUALITY === "bilanciata" && (levels[cap]?.width || 0) > BALANCED_MAX_WIDTH) {
          let below = -1;
          levels.forEach((level, index) => {
            const lw = level.width || 0;
            if (lw <= BALANCED_MAX_WIDTH && (below < 0 || lw >= (levels[below].width || 0))) below = index;
          });
          if (below >= 0) cap = below;
        }
        instance.autoLevelCapping = cap;
        if (!loadingRef.current) instance.startLevel = cap;
        (video as any).dataset.cap = levels[cap] ? levels[cap].width + "x" + levels[cap].height : "";
      };
      instance.on(HlsClass.Events.MANIFEST_PARSED, capToWidth);
      if (typeof ResizeObserver !== "undefined" && boxRef.current) {
        resize = new ResizeObserver(capToWidth);
        resize.observe(boxRef.current);
      }
      instance.loadSource(playbackKey);
      instance.attachMedia(video);
      setSourceReady(true);
    }).catch(() => fail(500));

    return cleanup;
  }, [direct, playbackKey, settledOk]);

  // Avvio e arresto. Fermandosi, hls.js smette anche di scaricare.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !direct || !playbackKey || !sourceReady) return undefined;
    const hls = hlsRef.current;
    if (!active) {
      video.pause();
      // stopLoad prima del primo startLoad lascia hls.js senza caricare il livello scelto (verificato in
      // Chrome: il trailer restava fermo). Si ferma solo un caricamento già avviato.
      if (loadingRef.current) {
        hls?.stopLoad();
        loadingRef.current = false;
      }
      return undefined;
    }
    if (hls) {
      hls.startLoad(video.currentTime > 0 ? video.currentTime : -1);
      loadingRef.current = true;
    } else if (nativeUrlRef.current && video.getAttribute("src") !== nativeUrlRef.current) {
      video.src = nativeUrlRef.current;
    }
    video.play().catch(() => undefined);
    if (startedRef.current) return undefined;
    const watchdog = window.setTimeout(() => {
      if (startedRef.current) return;
      hls?.stopLoad();
      loadingRef.current = false;
      setFailed(true);
      callbacks.current.onError?.(504);
    }, START_TIMEOUT_MS);
    return () => window.clearTimeout(watchdog);
  }, [active, direct, playbackKey, sourceReady]);

  const handlePlaying = () => {
    startedRef.current = true;
    if (!releaseRef.current) releaseRef.current = claimPlayback(owner);
    callbacks.current.onPlaying?.();
  };

  const handleEnded = () => {
    const video = videoRef.current;
    playsRef.current += 1;
    if (loop && video && playsRef.current < MAX_PLAYS) {
      video.currentTime = 0;
      video.play().catch(() => undefined);
      return;
    }
    hlsRef.current?.stopLoad();
    loadingRef.current = false;
    release();
    callbacks.current.onEnded?.();
  };

  if (!playbackKey || !direct) return null;

  return (
    <div
      ref={boxRef}
      data-testid="trailer-player"
      data-active={active ? "true" : "false"}
      style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#000" }}
    >
      <video
        ref={videoRef}
        muted={muted}
        playsInline
        preload="none"
        disablePictureInPicture
        onPlaying={handlePlaying}
        onEnded={handleEnded}
        onError={() => { if (!hlsRef.current && videoRef.current?.getAttribute("src")) { setFailed(true); callbacks.current.onError?.(500); } }}
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `translate(-50%, -50%) scale(${zoom})`,
          background: "#000",
        }}
      />
    </div>
  );
}
