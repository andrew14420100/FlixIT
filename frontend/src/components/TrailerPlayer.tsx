// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import type Hls from "hls.js";
import useResolvedTrailer from "src/hooks/useResolvedTrailer";
import YouTubeTrailer, { isYouTubeKey } from "src/components/YouTubeTrailer";
import { claimPlayback, pageSettled, prefersNativeHls } from "src/utils/videoBudget";

import loadHls from "src/utils/loadHls";
import { attachAdaptiveQuality, rememberedBandwidth, type Engine } from "src/utils/adaptiveEngine";

interface Props {
  videoKey: string;
  /** Copertina mostrata dal <video> finché non arriva il primo fotogramma. */
  poster?: string | null;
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

// Un trailer di sfondo gira al massimo due volte, poi torna l'immagine: dopo, guardarlo ancora è una scelta.
const MAX_PLAYS = 2;
// Se dopo tanto tempo non è partito nulla si smette di scaricare.
const START_TIMEOUT_MS = 20_000;

function DirectTrailerPlayer({
  videoKey,
  poster,
  muted = true,
  playing = true,
  loop = true,
  zoom = 1,
  onEnded,
  onPlaying,
  onError,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const nativeUrlRef = useRef<string | null>(null);
  const startedRef = useRef(false);
  // onPlaying va segnalato solo a primo fotogramma davvero presentato: l'evento
  // «playing» può arrivare mentre il video è ancora nero/non composto, e chi
  // sta sopra (hero) farebbe il crossfade su quel nero.
  const frameNotifiedRef = useRef(false);
  const framePendingRef = useRef(0);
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
  const visibleRatioRef = useRef(1);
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
      ([entry]) => {
        visibleRatioRef.current = entry?.intersectionRatio || 0;
        setInView(!!entry?.isIntersecting && entry.intersectionRatio >= 0.2);
      },
      { threshold: [0, 0.2, 0.5, 0.8, 1] }
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [playbackKey, direct]);

  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    frameNotifiedRef.current = false;
    framePendingRef.current += 1; // invalida eventuali attese della sorgente precedente
  }, [playbackKey]);
  useEffect(() => () => { framePendingRef.current += 1; }, []);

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
    let engine: Engine | null = null;

    const fail = (code: number) => {
      if (cancelled) return;
      setFailed(true);
      callbacks.current.onError?.(code);
    };

    const cleanup = () => {
      cancelled = true;
      engine?.detach();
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
        // Il tetto di qualità lo decide il motore adattivo; si parte dalla banda misurata nelle visite
        // precedenti, senza la prova sul livello più basso: i primi secondi non devono essere sfocati.
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: rememberedBandwidth(),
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
      // Qualità adattiva (utils/adaptiveQuality.ts): pixel mostrati, rete e sua stabilità, buffer,
      // fotogrammi persi, dispositivo, preferenza dell'utente e visibilità; cambia senza fermare il video.
      engine = attachAdaptiveQuality(instance, video, HlsClass, {
        box: () => boxRef.current,
        mode: "background",
        zoom,
        cover: true,
        visibleRatio: () => visibleRatioRef.current,
      });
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
    // Ripresa dopo pausa/scroll: il fotogramma c'è già, segnala subito.
    if (frameNotifiedRef.current) { callbacks.current.onPlaying?.(); return; }
    const video = videoRef.current as any;
    if (!video) return;
    const token = ++framePendingRef.current;
    const notify = () => {
      if (framePendingRef.current !== token || video.ended) return;
      frameNotifiedRef.current = true;
      callbacks.current.onPlaying?.();
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      video.requestVideoFrameCallback(notify);
      // Rete di sicurezza: se rVFC non scatta (video a opacità 0 in alcuni
      // browser) ma il tempo avanza davvero, il fotogramma c'è comunque.
      window.setTimeout(() => {
        if (!video.paused && video.currentTime > 0.05 && video.readyState >= 3) notify();
      }, 1200);
    } else {
      // Senza rVFC: due frame di composizione dopo «playing» (readyState è già
      // >= HAVE_CURRENT_DATA quando «playing» parte, il fotogramma è decodificato).
      requestAnimationFrame(() => requestAnimationFrame(notify));
    }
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
      style={{ position: "absolute", inset: 0, overflow: "hidden", background: "transparent" }}
    >
      <video
        ref={videoRef}
        poster={poster || undefined}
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
          filter: "none",
          background: "transparent",
        }}
      />
    </div>
  );
}
