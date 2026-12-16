// @ts-nocheck
/**
 * CustomVideoPlayer - native <video> player (no iframe).
 *  - HLS via hls.js (Chrome/Firefox/Edge) with native fallback (Safari/iOS); plain .mp4 supported too
 *  - Italian audio track auto-selected on MANIFEST_PARSED
 *  - Displays the resolution actually being played (4K UHD / 1440p / 1080p / 720p)
 *  - Manual HLS quality selector with direct plan labels (no Auto) on the control bar
 *  - MUI overlay: play/pause, +-10s, volume + mute, seekbar + times, fullscreen, next episode, audio menu
 *  - Controls auto-hide after 3s of mouse inactivity while playing
 *  - Resume from localStorage (key = storageKey/tmdbId) merged with `startAt`
 *  - Keyboard: Space/K play-pause, F fullscreen, Left/Right +-10s, Up/Down volume, M mute
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
// Limite di qualità del piano: vale solo per il player dei contenuti, si carica con lui.
import "src/playerQualityBootstrap";
// Pubblicità del player (piani gratuiti): serve solo nella pagina di riproduzione.
import "src/playerAdsBootstrap";
import { Box, CircularProgress, IconButton, Menu, MenuItem, Slider, Stack, Tooltip, Typography } from "@mui/material";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import Replay10RoundedIcon from "@mui/icons-material/Replay10Rounded";
import Forward10RoundedIcon from "@mui/icons-material/Forward10Rounded";
import VolumeUpRoundedIcon from "@mui/icons-material/VolumeUpRounded";
import VolumeDownRoundedIcon from "@mui/icons-material/VolumeDownRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import FullscreenRoundedIcon from "@mui/icons-material/FullscreenRounded";
import FullscreenExitRoundedIcon from "@mui/icons-material/FullscreenExitRounded";
import SkipNextRoundedIcon from "@mui/icons-material/SkipNextRounded";
import SettingsRoundedIcon from "@mui/icons-material/SettingsRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import PictureInPictureAltRoundedIcon from "@mui/icons-material/PictureInPictureAltRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED, requestDownload } from "src/utils/premiumAccess";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { describeProblem, problemFromMediaError } from "src/utils/playbackErrors";
import { activeSkip, shouldStartNextCountdown } from "src/utils/episodeFlow";
import { levelWithinQualityCap, qualityLabelForDimensions } from "src/utils/qualityClass";

const CONTROLS_HIDE_MS = 3000;
const SKIP_SECONDS = 10;
const SAVE_EVERY_MS = 5000;
const RESUME_MIN_SECONDS = 30;
const END_THRESHOLD_SECONDS = 20;
const STORAGE_PREFIX = "flixit_player_time:";
const MAX_NETWORK_RECOVERIES = 3;
const MAX_MEDIA_RECOVERIES = 2;
const STALL_FATAL_MS = 25000;
const NATIVE_ERROR_GRACE_MS = 800;
const HLS_CONFIG = {
  enableWorker: true,
  lowLatencyMode: false,
  backBufferLength: 60,
  maxBufferLength: 30,
  maxMaxBufferLength: 120,
  maxBufferSize: 96 * 1000 * 1000,
  startFragPrefetch: true,
  capLevelToPlayerSize: false,
  // Niente frammento di test alla qualità più bassa: si parte già dal
  // massimo del piano (startLevel in playerQualityBootstrap).
  testBandwidth: false,
  // Stima iniziale sopra il picco dei master 4K Bunny (Stranger Things
  // S2E1: picco 29,96 Mbps, media 10,34 Mbps): vale solo prima del primo
  // frammento, poi decide la banda misurata. Il fattore di discesa è
  // quello di default hls.js (0,95): con 0,9 per restare a 2160p nei
  // primi secondi (buffer < 2 frammenti, giudizio sul picco) servivano
  // 33,3 Mbps misurati, con 0,95 ne servono 31,5; a buffer pieno il
  // giudizio passa alla media e ne bastano ~10,9. Il pavimento ABR
  // condizionato in playerQualityBootstrap evita le cadute profonde.
  abrEwmaDefaultEstimate: 50_000_000,
  abrBandWidthFactor: 0.95,
  abrBandWidthUpFactor: 0.9,
  manifestLoadingTimeOut: 15000, manifestLoadingMaxRetry: 2, manifestLoadingRetryDelay: 800,
  levelLoadingTimeOut: 15000, levelLoadingMaxRetry: 3, levelLoadingRetryDelay: 800,
  fragLoadingTimeOut: 20000, fragLoadingMaxRetry: 4, fragLoadingRetryDelay: 800, fragLoadingMaxRetryTimeout: 8000,
  nudgeMaxRetry: 5,
};

export function readSavedTime(storageKey) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Number(parsed?.t) || 0;
  } catch {
    return 0;
  }
}

function writeSavedTime(storageKey, t, d) {
  try {
    if (!storageKey) return;
    if (d > 0 && d - t < END_THRESHOLD_SECONDS) {
      localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`);
      return;
    }
    localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify({ t: Math.floor(t), d: Math.floor(d || 0), at: Date.now() }));
  } catch {
    /* storage full / disabled */
  }
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

function isItalianTrack(track) {
  const lang = (track?.lang || "").toLowerCase();
  const name = (track?.name || "").toLowerCase();
  return lang === "it" || lang === "ita" || lang.startsWith("it-") || name.includes("italian") || name.includes("italiano");
}

function qualityFromDimensions(width = 0, height = 0) {
  // Classe equivalente 16:9 (3840x1600 = 4K, 2560x1066 = 1440p,
  // 1920x800 = 1080p): mai "4K" se la rendition massima è 1440p.
  return qualityLabelForDimensions(width, height);
}

function getSelectableQualityLevels(levels = []) {
  const byResolution = new Map();

  levels.forEach((level, index) => {
    const detected = qualityFromDimensions(level?.width, level?.height);
    if (!detected) return;

    const key = `${detected.width}x${detected.height}`;
    const candidate = {
      index,
      label: detected.label,
      width: detected.width,
      height: detected.height,
      classHeight: detected.classHeight,
      bitrate: Number(level?.bitrate) || 0,
    };
    const existing = byResolution.get(key);
    if (!existing || candidate.bitrate > existing.bitrate) byResolution.set(key, candidate);
  });

  return [...byResolution.values()].sort((a, b) =>
    (b.classHeight - a.classHeight) || (b.width - a.width) || (b.bitrate - a.bitrate)
  );
}

// Tetto qualità del piano pubblicato da useCurrentUser/bootstrap qualità:
// free/Base 720p, Pro 1080p, Unlimited 4K UHD, admin/superadmin senza limite (0).
function readQualityPlan() {
  try {
    const parsed = JSON.parse(localStorage.getItem("flixit_quality_plan") || "null");
    if (parsed && Number.isFinite(Number(parsed.maxHeight))) {
      return { tier: parsed.tier || "free", planLabel: parsed.planLabel || "",
        maxHeight: Number(parsed.maxHeight), maxLabel: parsed.maxLabel || "720p" };
    }
  } catch {}
  const cap = Number(localStorage.getItem("flixit_max_quality_height"));
  if (cap === 1080) return { tier: "pro", planLabel: "Pro", maxHeight: 1080, maxLabel: "1080p" };
  if (cap === 2160) return { tier: "unlimited", planLabel: "Unlimited", maxHeight: 2160, maxLabel: "4K UHD" };
  if (cap === 0) return { tier: "admin", planLabel: "Admin", maxHeight: 0, maxLabel: "4K UHD" };
  return { tier: "free", planLabel: "gratuito", maxHeight: 720, maxLabel: "720p" };
}

const ctrlBtnSx = {
  color: "#fff", width: { xs: 31, sm: 44 }, height: { xs: 36, sm: 44 },
  flexShrink: 0, p: { xs: 0.25, sm: 1 },
  "& .MuiSvgIcon-root": { fontSize: { xs: 22, sm: undefined } },
  transition: "transform 160ms ease, background-color 160ms ease",
  "&:hover": { bgcolor: "rgba(255,255,255,0.12)", transform: "scale(1.08)" },
};

const qualityBtnSx = {
  height: 32,
  minWidth: 48,
  px: 1,
  borderRadius: "4px",
  border: "1px solid rgba(255,255,255,0.42)",
  bgcolor: "rgba(0,0,0,0.28)",
  color: "rgba(255,255,255,0.86)",
  fontFamily: "inherit",
  fontSize: { xs: 10, md: 11 },
  lineHeight: 1,
  fontWeight: 800,
  cursor: "pointer",
  whiteSpace: "nowrap",
  transition: "background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 150ms ease",
  "&:hover": {
    bgcolor: "rgba(255,255,255,0.13)",
    borderColor: "rgba(255,255,255,0.85)",
    color: "#fff",
    transform: "translateY(-1px)",
  },
};

export default function CustomVideoPlayer({
  src, type = "hls", storageKey, startAt = 0, title = "", subtitle = "", poster,
  hasNext = false, nextInfo = null, markers = null, onNext, onBack, onProgress, onEnded, onError, autoPlay = false, captions, captionLabel = "Italiano",
  loadError = null, onRetryLoad = null, download = null,
}) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const hideTimerRef = useRef(null);
  const lastSaveRef = useRef(0);
  const resumeAppliedRef = useRef(false);
  const seekingRef = useRef(false);
  const userRequestedPlayRef = useRef(false);
  const fatalErrorTimerRef = useRef(null);
  // Cambio episodio: il contenitore resta lo stesso, quindi lo schermo
  // intero standard non si chiude. Se però il browser (iOS Safari col
  // fullscreen nativo del <video>) lo chiude cambiando sorgente, ricordiamo
  // che era attivo e proviamo a rientrare appena il nuovo episodio è pronto.
  const restoreFullscreenRef = useRef(false);
  const prevSrcRef = useRef(src);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => { const v = Number(localStorage.getItem("flixit_player_volume")); return Number.isFinite(v) && v > 0 ? v : 1; });
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [audioTracks, setAudioTracks] = useState([]);
  const [audioTrackId, setAudioTrackId] = useState(-1);
  const [menu, setMenu] = useState(null);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [subtitleId, setSubtitleId] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [pip, setPip] = useState(false);
  const [feedback, setFeedback] = useState("");
  const pipSupported = typeof document !== "undefined" && document.pictureInPictureEnabled
    && typeof HTMLVideoElement.prototype.requestPictureInPicture === "function";
  const menuOpen = menu?.open === true;
  const openMenu = (kind) => (event) => {
    const anchor = event.currentTarget;
    setMenu((current) => current?.open && current.anchor === anchor
      ? { ...current, open: false }
      : { kind, anchor, open: true });
  };
  const closeMenu = () => setMenu((current) => current?.open ? { ...current, open: false } : current);
  const [qualityLevels, setQualityLevels] = useState([]);
  // Nessuna "Automatica": di default è selezionato il massimo del piano
  // (null = default del piano); un numero è la scelta manuale dell'utente.
  const [selectedQuality, setSelectedQuality] = useState(null);
  const [qualityPlan, setQualityPlan] = useState(readQualityPlan);
  useEffect(() => {
    const update = () => setQualityPlan(readQualityPlan());
    window.addEventListener("flixit-quality-cap-changed", update);
    return () => window.removeEventListener("flixit-quality-cap-changed", update);
  }, []);
  // Se il piano viene riconosciuto dopo l'avvio (admin/Unlimited), sali
  // subito al massimo consentito invece di restare a 720/1080p. Se l'utente
  // ha scelto a mano una qualità più bassa, la sua scelta resta.
  useEffect(() => {
    if (selectedQuality !== null || !qualityLevels.length) return;
    const hls = hlsRef.current;
    if (!hls?.levels?.length) return;
    const allowed = qualityLevels.filter((level) => levelWithinQualityCap(level, qualityPlan.maxHeight));
    const best = allowed[0] || qualityLevels[qualityLevels.length - 1];
    if (!best) return;
    const referenceIndex = Number(hls.loadLevel) >= 0 ? Number(hls.loadLevel) : Number(hls.currentLevel);
    const reference = qualityLevels.find((level) => level.index === referenceIndex);
    if (!reference || reference.classHeight < best.classHeight) {
      try { hls.nextLevel = best.index; } catch {}
    }
  }, [qualityPlan, qualityLevels, selectedQuality]);
  const [fatalError, setFatalError] = useState(null);
  // Countdown prossimo episodio: null = inattivo, 3..1 = secondi rimasti.
  // Parte ai titoli di coda (credits_start o stima), una sola volta per
  // episodio/sorgente: started/cancelled vivono in un ref chiave
  // storageKey+src, così "Annulla" non viene riproposto nemmeno a fine file
  // e il cambio episodio azzera tutto. metadataKeyRef evita di valutare la
  // posizione residua del vecchio episodio prima che i metadati del nuovo
  // siano arrivati.
  const [nextCountdown, setNextCountdown] = useState(null);
  // Pulsante Salta intro/Salta stabile: {segment, phase}. Entra una volta,
  // resta per tutto l'intervallo, esce una volta (animazione di uscita).
  // Prima era derivato a ogni render da currentTime/markers: polling dei
  // marker, reset del tempo al cambio sorgente e resume lo facevano
  // comparire e scomparire a ripetizione.
  const [skipUi, setSkipUi] = useState(null);
  const skipUiRef = useRef(null);
  const skipExitTimerRef = useRef(null);
  const dismissedSkipsRef = useRef(new Map());
  const nextFlowRef = useRef({ key: "", started: false, cancelled: false });
  const metadataKeyRef = useRef("");
  const episodeFlowKey = `${storageKey || ""}|${src || ""}`;
  useEffect(() => {
    nextFlowRef.current = { key: episodeFlowKey, started: false, cancelled: false };
    metadataKeyRef.current = "";
    setNextCountdown(null);
    clearTimeout(skipExitTimerRef.current);
    skipUiRef.current = null;
    setSkipUi(null);
  }, [episodeFlowKey]);
  const [videoQuality, setVideoQuality] = useState(null);

  const resumeTarget = useMemo(() => Math.max(Number(startAt) || 0, readSavedTime(storageKey)), [startAt, storageKey]);

  const reportFatal = useCallback((message) => {
    const text = String(message || "Impossibile riprodurre lo stream");
    clearTimeout(fatalErrorTimerRef.current);
    setPlaying(false);
    setBuffering(false);
    setControlsVisible(true);
    setFatalError(text);
    try { onError?.(new Error(text)); } catch {}
  }, [onError]);

  const enterFullscreen = useCallback(() => {
    const el = containerRef.current; const v = videoRef.current;
    if (!el) return;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else if (v?.webkitEnterFullscreen) { try { v.webkitEnterFullscreen(); } catch {} }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const v = videoRef.current;
    restoreFullscreenRef.current = false;
    if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
    if (v?.webkitDisplayingFullscreen) { v.webkitExitFullscreen?.(); return; }
    enterFullscreen();
  }, [enterFullscreen]);

  // Rientro dopo cambio episodio se il browser ha chiuso il fullscreen
  // cambiando sorgente (iOS nativo). Senza gesto dell'utente alcuni browser
  // rifiutano: è il miglior sforzo possibile, il contenitore persistente
  // evita comunque l'uscita su desktop/Android.
  const restoreFullscreenIfNeeded = useCallback(() => {
    if (!restoreFullscreenRef.current) return;
    const v = videoRef.current;
    if (document.fullscreenElement === containerRef.current || v?.webkitDisplayingFullscreen) {
      restoreFullscreenRef.current = false;
      return;
    }
    restoreFullscreenRef.current = false;
    enterFullscreen();
  }, [enterFullscreen]);


  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    if (prevSrcRef.current && prevSrcRef.current !== src
      && (document.fullscreenElement === containerRef.current || video.webkitDisplayingFullscreen)) {
      restoreFullscreenRef.current = true;
    }
    prevSrcRef.current = src;
    if (!src) {
      // Episodio in preparazione: player e contenitore restano montati
      // (fullscreen incluso), si mostra solo lo spinner.
      setPlaying(false);
      setBuffering(true);
      setNextCountdown(null);
      setCurrentTime(0);
      setDuration(0);
      return undefined;
    }
    resumeAppliedRef.current = false;
    userRequestedPlayRef.current = false;
    setFatalError(null);
    setBuffering(true);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setMenu((current) => current?.open ? { ...current, open: false } : current);
    setAudioTracks([]);
    setAudioTrackId(-1);
    setSubtitleId(-1);
    setSubtitleTracks([]);
    setQualityLevels([]);
    setSelectedQuality(null);
    setVideoQuality(null);
    setNextCountdown(null);

    const useHls = type === "hls" || /\.m3u8(\?|$)/i.test(src) || /\/proxy\/hls/i.test(src);
    let hls = null;
    let recoveryTimer = null;

    const startAutoplay = () => {
      if (!autoPlay || !video.paused) return;
      video.autoplay = true;
      setBuffering(true);
      video.play().then(() => {
        setBuffering(false);
        setFatalError(null);
      }).catch(async (err) => {
        console.warn("[PLAYER] autoplay con audio fallito:", err?.name, err?.message);
        if (err?.name !== "NotAllowedError") {
          // Source/navigation races can reject play() even while HLS is still
          // recovering. The media error/stall watchdog below decides whether it
          // is actually terminal instead of flashing an error immediately.
          return;
        }
        try {
          video.muted = true;
          setMuted(true);
          await video.play();
          setBuffering(false);
          setFatalError(null);
          console.info("[PLAYER] autoplay avviato muted per policy browser");
        } catch (mutedErr) {
          console.warn("[PLAYER] autoplay muted fallito:", mutedErr?.name, mutedErr?.message);
          if (mutedErr?.name === "NotAllowedError") {
            setBuffering(false);
          }
        }
      });
    };

    if (useHls && Hls.isSupported()) {
      hls = new Hls(HLS_CONFIG);
      hlsRef.current = hls;
      let networkRecoveries = 0;
      let mediaRecoveries = 0;
      const fail = (message) => {
        clearTimeout(recoveryTimer);
        try { hls.stopLoad(); } catch {}
        reportFatal(message);
      };
      let selectedInitialAudio = false;
      const syncAudio = (tracks) => {
        setAudioTracks(tracks.map((t, i) => ({ id: i, name: t.name || t.lang || `Traccia ${i + 1}`, lang: t.lang || "" })));
        if (!selectedInitialAudio && tracks.length) {
          selectedInitialAudio = true;
          const italian = tracks.findIndex(isItalianTrack);
          if (italian >= 0) hls.audioTrack = italian;
        }
        setAudioTrackId(hls.audioTrack);
      };
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => syncAudio(data.audioTracks || []));
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (hls.audioTracks?.length) syncAudio(hls.audioTracks);
        setQualityLevels(getSelectableQualityLevels(hls.levels || []));
        startAutoplay();
      });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        setSubtitleTracks((data.subtitleTracks || []).map((track, id) => ({
          id, name: track.name || track.lang || `Traccia ${id + 1}`,
        })));
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        const level = hls.levels?.[data?.level];
        const detected = qualityFromDimensions(level?.width, level?.height);
        if (detected) setVideoQuality(detected);
      });
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_e, data) => setAudioTrackId(data?.id ?? hls.audioTrack));
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (networkRecoveries >= MAX_NETWORK_RECOVERIES) return fail("Connessione allo stream persa. Riprova.");
          networkRecoveries += 1;
          setBuffering(true);
          clearTimeout(recoveryTimer);
          recoveryTimer = setTimeout(() => {
            try { hls.startLoad(video.currentTime || -1); } catch {}
          }, 600 * networkRecoveries);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (mediaRecoveries >= MAX_MEDIA_RECOVERIES) return fail("Errore di decodifica del video");
          mediaRecoveries += 1;
          if (mediaRecoveries === 2) hls.swapAudioCodec();
          hls.recoverMediaError();
        } else {
          fail("Impossibile riprodurre lo stream");
        }
      });
      hls.on(Hls.Events.FRAG_BUFFERED, () => { networkRecoveries = 0; });
      hls.loadSource(src);
      hls.attachMedia(video);
    } else {
      // Safari/HLS nativo: il browser sceglie da solo i livelli e non può
      // mandare l'Authorization, quindi per le sorgenti Bunny si chiede al
      // backend la master playlist già filtrata al tetto del piano (token
      // qualità firmato dal server). Se qualcosa fallisce, sorgente
      // originale: la visione non si blocca mai.
      let cancelled = false;
      const playNative = (url) => {
        if (cancelled) return;
        video.src = url;
        if (autoPlay) {
          if (video.readyState >= 2) startAutoplay();
          else video.addEventListener("canplay", startAutoplay, { once: true });
        }
      };
      let bunnyHls = false;
      try { bunnyHls = useHls && /^[a-z0-9-]+\.b-cdn\.net$/i.test(new URL(src).hostname); } catch {}
      if (bunnyHls) {
        // Anche admin/Unlimited passano dal manifest filtrato: Safari da
        // solo sceglierebbe spesso 1080p per schermo/rete. Il backend
        // lascia solo la migliore rendition consentita dal piano.
        const token = localStorage.getItem("user_token");
        fetch("/api/public/ads/playback-policy", {
          cache: "no-store",
          headers: token ? { Accept: "application/json", Authorization: `Bearer ${token}` } : { Accept: "application/json" },
        }).then((res) => (res.ok ? res.json() : null)).then(async (policy) => {
          if (!policy?.quality_token) return playNative(src);
          const manifestUrl = `/api/public/playback/manifest?src=${encodeURIComponent(src)}&qt=${encodeURIComponent(policy.quality_token)}`;
          try {
            const check = await fetch(manifestUrl, { cache: "no-store" });
            if (!check.ok) throw new Error("manifest");
            await check.text();
            playNative(manifestUrl);
          } catch {
            playNative(src);
          }
        }).catch(() => playNative(src));
      } else {
        playNative(src);
      }
      return () => {
        cancelled = true;
        clearTimeout(recoveryTimer);
        clearTimeout(fatalErrorTimerRef.current);
        video.removeEventListener("canplay", startAutoplay);
        // Niente removeAttribute/load: su iOS Safari svuotare il <video>
        // chiude il fullscreen nativo. La nuova sorgente sostituisce la
        // vecchia sullo stesso elemento; allo smontaggio ci pensa il DOM.
      };
    }

    return () => {
      clearTimeout(recoveryTimer);
      clearTimeout(fatalErrorTimerRef.current);
      if (hls) { hls.destroy(); hlsRef.current = null; }
      video.removeEventListener("canplay", startAutoplay);
      video.removeAttribute("src");
      video.load();
    };
  }, [src, type, autoPlay, reportFatal]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    video.volume = volume;
    video.muted = muted;

    const clearFatalTimer = () => {
      clearTimeout(fatalErrorTimerRef.current);
      fatalErrorTimerRef.current = null;
    };
    const armStallWatchdog = () => {
      clearFatalTimer();
      fatalErrorTimerRef.current = setTimeout(() => {
        if (video.ended || fatalError) return;
        if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
          reportFatal("La riproduzione non riesce a ripartire. Riprova.");
        }
      }, STALL_FATAL_MS);
    };

    const updateVideoQuality = () => {
      const detected = qualityFromDimensions(video.videoWidth, video.videoHeight);
      if (detected) setVideoQuality(detected);
    };
    const applyResume = () => {
      if (resumeAppliedRef.current) return;
      resumeAppliedRef.current = true;
      const d = video.duration || 0;
      if (resumeTarget > RESUME_MIN_SECONDS && (!d || resumeTarget < d - END_THRESHOLD_SECONDS)) {
        try { video.currentTime = resumeTarget; } catch { /* not seekable yet */ }
      }
    };
    const onLoadedMeta = () => {
      setDuration(video.duration || 0);
      if (video.duration > 0) metadataKeyRef.current = episodeFlowKey;
      applyResume();
      // Tempo reale subito (dopo il resume): senza, lo stato restava a 0 e
      // Salta/Salta intro lampeggiavano prima del primo timeupdate.
      setCurrentTime(video.currentTime || 0);
      updateVideoQuality();
    };
    const onDuration = () => {
      setDuration(video.duration || 0);
      if (video.duration > 0) metadataKeyRef.current = episodeFlowKey;
    };
    const onTime = () => {
      if (seekingRef.current) return;
      const t = video.currentTime || 0;
      setCurrentTime(t);
      const now = Date.now();
      if (now - lastSaveRef.current > SAVE_EVERY_MS) {
        lastSaveRef.current = now;
        writeSavedTime(storageKey, t, video.duration || 0);
        onProgress?.(t, video.duration || 0);
      }
    };
    const onPlay = () => {
      clearFatalTimer();
      setFatalError(null);
      setPlaying(true);
      setBuffering(false);
      updateVideoQuality();
    };
    const onPause = () => {
      clearFatalTimer();
      setPlaying(false);
      setBuffering(false);
      writeSavedTime(storageKey, video.currentTime, video.duration || 0);
      onProgress?.(video.currentTime, video.duration || 0);
    };
    const onSeeked = () => { setCurrentTime(video.currentTime || 0); if (video.paused) setBuffering(false); };
    const onWaiting = () => { setBuffering(true); armStallWatchdog(); };
    const onStalled = () => { setBuffering(true); armStallWatchdog(); };
    const onPlaying = () => {
      clearFatalTimer();
      setFatalError(null);
      setBuffering(false);
      updateVideoQuality();
      restoreFullscreenIfNeeded();
    };
    const onCanPlay = () => { clearFatalTimer(); setBuffering(false); updateVideoQuality(); restoreFullscreenIfNeeded(); };
    const onEnd = () => {
      clearFatalTimer();
      setPlaying(false);
      setBuffering(false);
      writeSavedTime(storageKey, video.duration || 0, video.duration || 0);
      onProgress?.(video.duration || 0, video.duration || 0);
      onEnded?.();
      // Fallback a fine file solo se il countdown ai crediti non è mai
      // partito e l'utente non l'ha annullato per questo episodio.
      const flow = nextFlowRef.current;
      if (hasNext && onNext && flow.key === episodeFlowKey && !flow.started && !flow.cancelled) {
        flow.started = true;
        setNextCountdown(3);
      }
    };
    const onVolume = () => { setMuted(video.muted); setVolume(video.volume); };
    const onErr = () => {
      if (hlsRef.current) return;
      clearFatalTimer();
      fatalErrorTimerRef.current = setTimeout(() => {
        if (video.error) {
          // MediaError: 4 = formato o codec non supportati da questo browser, 2 = rete.
          const { title, message } = describeProblem({ kind: problemFromMediaError(video.error.code) });
          reportFatal(`${title}. ${message}`);
        }
      }, NATIVE_ERROR_GRACE_MS);
    };

    video.addEventListener("loadedmetadata", onLoadedMeta);
    video.addEventListener("durationchange", onDuration);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onStalled);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("resize", updateVideoQuality);
    video.addEventListener("ended", onEnd);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("error", onErr);
    return () => {
      clearFatalTimer();
      video.removeEventListener("loadedmetadata", onLoadedMeta);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onStalled);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("resize", updateVideoQuality);
      video.removeEventListener("ended", onEnd);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("error", onErr);
    };
  }, [storageKey, resumeTarget, onProgress, onEnded, reportFatal, src, fatalError, hasNext, onNext, restoreFullscreenIfNeeded, episodeFlowKey]);

  useEffect(() => {
    const flush = () => { const v = videoRef.current; if (v && v.currentTime > 0) writeSavedTime(storageKey, v.currentTime, v.duration || 0); };
    const onVis = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => { flush(); window.removeEventListener("beforeunload", flush); document.removeEventListener("visibilitychange", onVis); };
  }, [storageKey]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;

    if (v.paused) {
      userRequestedPlayRef.current = true;
      setFatalError(null);
      setBuffering(true);
      v.play().then(() => {
        clearTimeout(fatalErrorTimerRef.current);
        setFatalError(null);
      }).catch((err) => {
        const browserBlocked = err?.name === "NotAllowedError";
        if (browserBlocked) {
          setBuffering(false);
          setFatalError(null);
          return;
        }
        clearTimeout(fatalErrorTimerRef.current);
        fatalErrorTimerRef.current = setTimeout(() => {
          const current = videoRef.current;
          if (current && current.paused && current.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
            reportFatal("La riproduzione non è riuscita ad avviarsi. Riprova.");
          }
        }, 1500);
      });
    } else {
      v.pause();
    }
  }, [reportFatal]);

  const retryPlayback = useCallback(() => {
    clearTimeout(fatalErrorTimerRef.current);
    setFatalError(null);
    setBuffering(true);
    setControlsVisible(true);
    // Recreate every transient resolver/HLS state cleanly. Stream resolution is
    // cached/coalesced, so a retry reload is inexpensive while being much more
    // reliable than reusing a HLS instance that already exhausted recovery.
    window.location.reload();
  }, []);

  const skip = useCallback((delta) => {
    const v = videoRef.current; if (!v) return;
    const d = v.duration || Infinity;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), d);
    setCurrentTime(v.currentTime);
  }, []);

  const skipKeyFor = useCallback((segment) => (
    segment ? `${episodeFlowKey}|${segment.kind}` : ""
  ), [episodeFlowKey]);

  const hideSkip = useCallback((immediate = false) => {
    const current = skipUiRef.current;
    if (!current) return;
    clearTimeout(skipExitTimerRef.current);
    if (immediate || current.phase === "out") {
      skipUiRef.current = null;
      setSkipUi(null);
      return;
    }
    const leaving = { ...current, phase: "out" };
    skipUiRef.current = leaving;
    setSkipUi(leaving);
    skipExitTimerRef.current = setTimeout(() => {
      if (skipUiRef.current?.phase === "out") {
        skipUiRef.current = null;
        setSkipUi(null);
      }
    }, 280);
  }, []);

  // Valutazione stabile: durante seek/preparazione/countdown si congela lo
  // stato; un marker aggiornato dal polling aggiorna solo la fine del
  // segmento già mostrato, senza rimontare il pulsante.
  useEffect(() => {
    if (!src || fatalError || nextCountdown !== null
      || metadataKeyRef.current !== episodeFlowKey) {
      hideSkip(true);
      return;
    }
    if (seekingRef.current) return; // congela: niente toggle durante lo scrub
    // Un salto già usato si dimentica quando si esce dall'intervallo: se
    // l'utente torna indietro nell'intro, il pulsante ricompare.
    for (const [key, range] of dismissedSkipsRef.current) {
      if (currentTime < range.start - 2 || currentTime > range.end + 1) {
        dismissedSkipsRef.current.delete(key);
      }
    }
    const candidate = activeSkip(markers, currentTime);
    const current = skipUiRef.current;
    if (candidate && !dismissedSkipsRef.current.has(skipKeyFor(candidate))) {
      clearTimeout(skipExitTimerRef.current);
      if (!current || current.segment.kind !== candidate.kind || current.phase === "out") {
        const next = { segment: candidate, phase: "in" };
        skipUiRef.current = next;
        setSkipUi(next);
      } else if (current.segment.end !== candidate.end || current.segment.start !== candidate.start) {
        const next = { segment: candidate, phase: "in" };
        skipUiRef.current = next;
        setSkipUi(next);
      }
      return;
    }
    if (current?.phase === "in") {
      // Isteresi a fine intervallo: resta fino alla fine vera, esce una volta.
      if (currentTime >= current.segment.start && currentTime < current.segment.end) return;
      hideSkip();
    }
  }, [markers, currentTime, src, fatalError, nextCountdown, episodeFlowKey, hideSkip, skipKeyFor]);

  useEffect(() => () => clearTimeout(skipExitTimerRef.current), []);

  const skipSegment = skipUi?.segment || null;
  const doSkip = useCallback(() => {
    const v = videoRef.current;
    const segment = skipUiRef.current?.segment
      || activeSkip(markers, v?.currentTime || 0);
    if (!v || !segment) return;
    dismissedSkipsRef.current.set(skipKeyFor(segment), segment);
    hideSkip();
    v.currentTime = segment.end + 0.05;
    setCurrentTime(segment.end + 0.05);
    if (v.paused) v.play().catch(() => {});
  }, [markers, hideSkip, skipKeyFor]);

  const changeVolume = useCallback((value) => {
    const v = videoRef.current; if (!v) return;
    const clamped = Math.min(1, Math.max(0, value));
    v.volume = clamped; v.muted = clamped === 0;
    setVolume(clamped); setMuted(clamped === 0);
    localStorage.setItem("flixit_player_volume", String(clamped));
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current; if (!v) return;
    if (v.muted || v.volume === 0) { v.muted = false; if (v.volume === 0) { v.volume = 0.5; setVolume(0.5); } setMuted(false); }
    else { v.muted = true; setMuted(true); }
  }, []);

  const selectAudioTrack = useCallback((id) => {
    if (hlsRef.current) hlsRef.current.audioTrack = id;
    setAudioTrackId(id);
    setMenu((current) => current?.open ? { ...current, open: false } : current);
  }, []);

  const selectQuality = useCallback((value) => {
    const hls = hlsRef.current;
    if (!hls) return;
    // Niente "Automatica": si seleziona un livello esplicito. Il bootstrap
    // qualità impedisce comunque di superare il tetto del piano.
    const levelIndex = Number(value);
    if (!Number.isInteger(levelIndex) || !hls.levels?.[levelIndex]) return;
    hls.__flixitManualQuality = true;
    hls.currentLevel = levelIndex;
    hls.nextLevel = levelIndex;
    setSelectedQuality(levelIndex);
    setControlsVisible(true);
  }, []);

  const [downloadBusy, setDownloadBusy] = useState(false);
  const downloadAllowed = ["pro", "unlimited", "admin", "superadmin"].includes(qualityPlan.tier);
  const handleDownload = useCallback(async () => {
    if (!download || downloadBusy) return;
    if (!downloadAllowed) { window.location.assign("/premium"); return; }
    setDownloadBusy(true);
    try {
      const result = await requestDownload(download);
      setFeedback(`Download avviato${result?.quality_label ? ` · ${result.quality_label}` : ""}`);
    } catch (err) {
      if (err?.upsellUrl) { window.location.assign(err.upsellUrl); return; }
      setFeedback(err?.message || "Download non disponibile. Riprova più tardi.");
    } finally {
      setDownloadBusy(false);
      window.setTimeout(() => setFeedback(""), 6000);
    }
  }, [download, downloadBusy, downloadAllowed]);

  useEffect(() => {
    const video = videoRef.current;
    const onFs = () => setIsFullscreen(
      !!document.fullscreenElement || !!videoRef.current?.webkitDisplayingFullscreen);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    video?.addEventListener("webkitbeginfullscreen", onFs);
    video?.addEventListener("webkitendfullscreen", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
      video?.removeEventListener("webkitbeginfullscreen", onFs);
      video?.removeEventListener("webkitendfullscreen", onFs);
    };
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && !menuOpen && !containerRef.current?.querySelector(":focus-visible")) setControlsVisible(false);
    }, CONTROLS_HIDE_MS);
  }, [menuOpen]);

  useEffect(() => { wakeControls(); return () => clearTimeout(hideTimerRef.current); }, [wakeControls, playing]);

  // Countdown ai titoli di coda: appena la posizione in riproduzione
  // raggiunge credits_start (o la stima) parte la card, senza aspettare la
  // fine del file. I marker possono arrivare in ritardo dal rilevamento
  // automatico (polling in WatchPage): l'effetto si rivaluta e parte anche
  // se si è già oltre i crediti, purché in play.
  useEffect(() => {
    const flow = nextFlowRef.current;
    if (fatalError || seekingRef.current || flow.key !== episodeFlowKey || metadataKeyRef.current !== episodeFlowKey) return;
    if (shouldStartNextCountdown({
      markers, duration, currentTime, playing, hasNext,
      alreadyStarted: flow.started, cancelled: flow.cancelled,
    })) {
      flow.started = true;
      setNextCountdown(3);
    }
  }, [markers, duration, currentTime, playing, hasNext, fatalError, episodeFlowKey]);

  useEffect(() => {
    if (nextCountdown === null) return undefined;
    if (nextCountdown <= 0) { setNextCountdown(null); onNext?.(); return undefined; }
    // In pausa ai crediti il conto si ferma (l'utente sta guardando la
    // scena); a file finito invece deve continuare fino al prossimo.
    if (!playing && !videoRef.current?.ended) return undefined;
    const timer = window.setTimeout(() => setNextCountdown((value) => (value === null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, onNext, playing]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      if (menuOpen || e.target?.closest?.("button, [role='menuitem']") && (e.key === " " || e.key === "Enter")
        || tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;
      switch (e.key) {
        case " ": case "k": case "K": e.preventDefault(); togglePlay(); break;
        case "f": case "F": e.preventDefault(); toggleFullscreen(); break;
        case "m": case "M": e.preventDefault(); toggleMute(); break;
        case "s": case "S": e.preventDefault(); doSkip(); break;
        case "ArrowLeft": e.preventDefault(); skip(-SKIP_SECONDS); break;
        case "ArrowRight": e.preventDefault(); skip(SKIP_SECONDS); break;
        case "ArrowUp": e.preventDefault(); changeVolume((videoRef.current?.volume ?? volume) + 0.1); break;
        case "ArrowDown": e.preventDefault(); changeVolume((videoRef.current?.volume ?? volume) - 0.1); break;
        default: return;
      }
      wakeControls();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, toggleFullscreen, toggleMute, skip, changeVolume, wakeControls, volume, menuOpen, doSkip]);

  const onSeekChange = (_e, value) => { seekingRef.current = true; setCurrentTime(Number(value)); };
  const onSeekCommit = (_e, value) => {
    const v = videoRef.current;
    if (v) v.currentTime = Number(value);
    seekingRef.current = false;
    wakeControls();
  };

  const VolumeIcon = muted || volume === 0 ? VolumeOffRoundedIcon : volume < 0.5 ? VolumeDownRoundedIcon : VolumeUpRoundedIcon;
  const showOverlay = !!src && (controlsVisible || !playing || !!fatalError || menuOpen);
  const pickSubtitle = (id) => {
    const hls = hlsRef.current;
    const video = videoRef.current;
    if (hls) {
      hls.subtitleTrack = typeof id === "number" ? id : -1;
      hls.subtitleDisplay = typeof id === "number" && id >= 0;
      const nativeTrack = video?.querySelector("track")?.track;
      if (nativeTrack) nativeTrack.mode = id === "caption-file" ? "showing" : "disabled";
    } else {
      Array.from(video?.textTracks || []).forEach((track, index) => {
        if (track.kind === "captions" || track.kind === "subtitles") {
          track.mode = id === `native-${index}` ? "showing" : "disabled";
        }
      });
    }
    setSubtitleId(id);
    closeMenu();
  };
  const pickSpeed = (rate) => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setSpeed(rate);
    closeMenu();
  };
  const restart = () => {
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration)) {
      video.currentTime = 0;
      setCurrentTime(0);
    }
    wakeControls();
  };
  const togglePip = async () => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    try {
      if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
      else {
        if (document.fullscreenElement) await document.exitFullscreen();
        await video.requestPictureInPicture();
      }
      setFeedback("");
    } catch {
      setFeedback("Picture-in-picture non disponibile per questo video.");
    }
  };
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const sync = () => setPip(document.pictureInPictureElement === video);
    video.addEventListener("enterpictureinpicture", sync);
    video.addEventListener("leavepictureinpicture", sync);
    return () => {
      video.removeEventListener("enterpictureinpicture", sync);
      video.removeEventListener("leavepictureinpicture", sync);
      if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
    };
  }, []);
  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks?.addEventListener) return undefined;
    const update = () => {
      if (hlsRef.current) return;
      setSubtitleTracks(Array.from(tracks).flatMap((track, index) =>
        track.kind === "subtitles" || track.kind === "captions"
          ? [{ id: `native-${index}`, name: track.label || track.language || `Traccia ${index + 1}` }]
          : []));
    };
    update();
    tracks.addEventListener("addtrack", update);
    tracks.addEventListener("removetrack", update);
    return () => {
      tracks.removeEventListener("addtrack", update);
      tracks.removeEventListener("removetrack", update);
    };
  }, [src]);
  const subtitles = captions && !subtitleTracks.some((track) => String(track.id).startsWith("native-"))
    ? [...subtitleTracks, { id: "caption-file", name: captionLabel }]
    : subtitleTracks;
  const row = (key, label, active, action) => (
    <MenuItem key={key} className="watch-menu-row" selected={active} onClick={action} data-testid={String(key)}
      role={key === "settings-back" ? "menuitem" : "menuitemradio"}
      aria-checked={key === "settings-back" ? undefined : active}>
      {label}{active && <span className="watch-menu-check" aria-hidden="true">✓</span>}
    </MenuItem>
  );
  // Livelli mostrati: solo quelli entro il tetto del piano; se la sorgente
  // non ha ancora rendition basse, resta la più bassa disponibile.
  const allowedLevels = (() => {
    if (!qualityPlan.maxHeight) return qualityLevels;
    const within = qualityLevels.filter((level) => levelWithinQualityCap(level, qualityPlan.maxHeight));
    if (within.length) return within;
    return qualityLevels.length ? [qualityLevels[qualityLevels.length - 1]] : [];
  })();
  const defaultLevel = allowedLevels[0] || null;
  const chosenLevel = allowedLevels.find((level) => level.index === selectedQuality) || defaultLevel;
  // Etichetta reale, mai "Auto" e mai il solo nome del piano: è la migliore
  // rendition consentita presente nel manifest (1440p resta 1440p anche per
  // admin/Unlimited). Su Safari/HLS nativo arriva dai pixel del video, che
  // il manifest filtrato forza già al massimo consentito.
  const qualityButtonLabel = chosenLevel?.label || videoQuality?.label || "Qualità";
  const qualityNote = qualityPlan.planLabel
    ? `Fino a ${qualityPlan.maxLabel} col piano ${qualityPlan.planLabel}`
    : `Fino a ${qualityPlan.maxLabel}`;
  // Upsell Premium nel menu qualità: solo per chi ha un tetto da sbloccare.
  const premiumUpsell = qualityPlan.tier === "pro"
    ? { headline: "4K UHD con Unlimited", subline: `Il tuo piano Pro arriva fino a 1080p e ${EARLY_LABEL_AFTER.toLowerCase()} · Unlimited aggiunge 4K, download 4K e ${EARLY_LABEL_UNLIMITED.toLowerCase()}` }
    : qualityPlan.tier === "base"
      ? { headline: "1080p con Pro, 4K con Unlimited", subline: `Il tuo piano Base arriva fino a 720p e ${EARLY_LABEL_AFTER.toLowerCase()} · Pro toglie la pubblicità e aggiunge il download 1080p, Unlimited ${EARLY_LABEL_UNLIMITED.toLowerCase()}` }
      : qualityPlan.tier === "free"
        ? { headline: "1080p con Pro, 4K con Unlimited", subline: `Ora guardi fino a 720p, con pubblicità, senza download e ${EARLY_LABEL_AFTER.toLowerCase()}` }
        : null;
  const showQualityButton = allowedLevels.length > 0 || qualityPlan.maxHeight > 0;

  return (
    <Box
      ref={containerRef}
      data-testid="custom-video-player"
      data-controls={showOverlay ? "visible" : "hidden"}
      data-quality={videoQuality?.label || "unknown"}
      data-fatal-error={fatalError ? "true" : "false"}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
      onFocusCapture={wakeControls}
      onMouseLeave={() => { if (playing && !menuOpen) setControlsVisible(false); }}
      onClick={(e) => { if (!fatalError && e.target === videoRef.current) togglePlay(); }}
      onDoubleClick={(e) => { if (e.target === videoRef.current) toggleFullscreen(); }}
      sx={{ position: "relative", width: "100%", height: "100%", bgcolor: "#000", overflow: "hidden", cursor: showOverlay ? "default" : "none", userSelect: "none" }}
    >
      <video
        ref={videoRef}
        data-testid="native-video"
        poster={poster || undefined}
        playsInline
        autoPlay={autoPlay}
        preload="auto"
        style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", background: "#000", filter: "none", transform: "none" }}
      >{captions && <track kind="subtitles" label={captionLabel} srcLang="it" src={captions} />}</video>
      {feedback && <Box role="status" onClick={() => setFeedback("")}
        sx={{ position: "absolute", bottom: 124, right: 24, p: 1.5, borderRadius: 2, bgcolor: "rgba(0,0,0,.8)", zIndex: 5 }}>{feedback}</Box>}

      {buffering && !fatalError && !loadError && (
        <Box data-testid="player-buffering" sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
          <Box sx={{ display: "grid", placeItems: "center", gap: 2 }}>
            <CircularProgress size={64} thickness={3} sx={{ color: "#e50914" }} />
            {!src && (
              <Typography sx={{ color: "rgba(255,255,255,.85)", fontSize: 15, fontWeight: 700 }}>
                Preparazione episodio…
              </Typography>
            )}
          </Box>
        </Box>
      )}

      {!src && loadError && !fatalError && (
        <Box data-testid="player-load-error" sx={{ position: "absolute", inset: 0, zIndex: 20,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: 2, px: 3, textAlign: "center", bgcolor: "rgba(0,0,0,.88)" }}>
          <Typography sx={{ color: "#fff", fontSize: { xs: 21, md: 28 }, fontWeight: 800 }}>
            {loadError.title}
          </Typography>
          <Typography sx={{ color: "rgba(255,255,255,.68)", fontSize: { xs: 14, md: 16 }, maxWidth: 560 }}>
            {loadError.message}
          </Typography>
          <Stack direction="row" spacing={1.5} sx={{ mt: 1 }}>
            {onRetryLoad && (
              <Box component="button" type="button" onClick={onRetryLoad} data-testid="player-load-retry"
                sx={{ border: 0, borderRadius: 1, px: 3, py: 1.25, bgcolor: "#fff", color: "#000",
                  fontWeight: 800, fontSize: 15, cursor: "pointer" }}>
                Riprova
              </Box>
            )}
            {onBack && (
              <Box component="button" type="button" onClick={onBack} data-testid="player-load-back"
                sx={{ border: 0, borderRadius: 1, px: 3, py: 1.25, bgcolor: "rgba(109,109,110,.7)",
                  color: "#fff", fontWeight: 800, fontSize: 15, cursor: "pointer" }}>
                Indietro
              </Box>
            )}
          </Stack>
        </Box>
      )}

      {fatalError && (
        <Box
          data-testid="player-fatal-error"
          sx={{
            position: "absolute",
            inset: 0,
            zIndex: 20,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 2,
            px: 3,
            textAlign: "center",
            bgcolor: "rgba(0,0,0,.88)",
            background: "radial-gradient(circle at center, rgba(35,35,35,.92), rgba(0,0,0,.96) 70%)",
          }}
        >
          <Typography sx={{ color: "#fff", fontSize: { xs: 21, md: 28 }, fontWeight: 800 }}>
            Riproduzione interrotta
          </Typography>
          <Typography sx={{ color: "rgba(255,255,255,.68)", fontSize: { xs: 14, md: 16 }, maxWidth: 560 }}>
            {fatalError}
          </Typography>
          <Stack direction="row" spacing={1.5} sx={{ mt: 1 }}>
            <Box
              component="button"
              type="button"
              onClick={retryPlayback}
              data-testid="player-retry-button"
              sx={{ border: 0, borderRadius: 1, px: 3, py: 1.25, bgcolor: "#fff", color: "#000", fontWeight: 800, fontSize: 15, cursor: "pointer", "&:hover": { bgcolor: "rgba(255,255,255,.82)" } }}
            >
              Riprova
            </Box>
            {onBack ? (
              <Box
                component="button"
                type="button"
                onClick={onBack}
                data-testid="player-error-back-button"
                sx={{ border: 0, borderRadius: 1, px: 3, py: 1.25, bgcolor: "rgba(109,109,110,.7)", color: "#fff", fontWeight: 800, fontSize: 15, cursor: "pointer", "&:hover": { bgcolor: "rgba(109,109,110,.9)" } }}
              >
                Indietro
              </Box>
            ) : null}
          </Stack>
        </Box>
      )}

      {!fatalError && !playing && !buffering && (
        <Box onClick={togglePlay} data-testid="player-center-play"
          sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", cursor: "pointer" }}>
          <Box sx={{ width: 96, height: 96, borderRadius: "50%", bgcolor: "rgba(0,0,0,0.55)", border: "2px solid rgba(255,255,255,0.7)", display: "grid", placeItems: "center", backdropFilter: "blur(6px)", transition: "transform 200ms ease, background-color 200ms ease", "&:hover": { transform: "scale(1.06)", bgcolor: "rgba(229,9,20,0.85)", borderColor: "transparent" } }}>
            <PlayArrowRoundedIcon sx={{ fontSize: 60, color: "#fff", ml: 0.5 }} />
          </Box>
        </Box>
      )}

      <Box sx={{ position: "absolute", top: 0, left: 0, right: 0, px: { xs: 2, md: 3.5 },
        pt: { xs: 2, md: 3 }, pb: { xs: 5, md: 7 }, display: "flex", alignItems: "center", gap: { xs: 1.5, md: 2 },
        background: "linear-gradient(to bottom, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.55) 55%, rgba(0,0,0,0) 100%)",
        opacity: fatalError ? 0 : (!src || showOverlay) ? 1 : 0,
        transform: (!src || showOverlay) ? "translateY(0)" : "translateY(-12px)",
        transition: "opacity 280ms ease, transform 280ms ease",
        pointerEvents: !fatalError && (!src || showOverlay) ? "auto" : "none" }}>
        {onBack && (
          <IconButton onClick={onBack} data-testid="back-button" aria-label="Indietro"
            sx={{ ...ctrlBtnSx, width: { xs: 48, md: 54 }, height: { xs: 48, md: 54 }, flexShrink: 0,
              bgcolor: "rgba(0,0,0,0.55)", border: "1px solid rgba(255,255,255,0.28)",
              boxShadow: "0 4px 18px rgba(0,0,0,0.55)",
              "&:hover": { bgcolor: "#e50914", borderColor: "transparent", transform: "scale(1.08)" } }}>
            <ArrowBackIcon sx={{ fontSize: { xs: 26, md: 30 } }} />
          </IconButton>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography data-testid="player-title" noWrap sx={{ color: "#fff", fontWeight: 850,
            fontSize: { xs: 20, sm: 24, md: 30 }, lineHeight: 1.15, letterSpacing: 0.1,
            textShadow: "0 2px 4px rgba(0,0,0,0.9), 0 4px 18px rgba(0,0,0,0.85)" }}>{title}</Typography>
          {subtitle && <Typography data-testid="player-episode" noWrap sx={{ mt: 0.25,
            color: "rgba(255,255,255,0.94)", fontWeight: 650, fontSize: { xs: 14.5, md: 17 }, lineHeight: 1.3,
            textShadow: "0 2px 4px rgba(0,0,0,0.9), 0 3px 14px rgba(0,0,0,0.85)" }}>{subtitle}</Typography>}
        </Box>
      </Box>

      {skipSegment && !fatalError && nextCountdown === null && (
        <Box component="button" type="button" onClick={doSkip}
          key={`skip-${skipSegment.kind}`}
          className="dg-player-pop"
          data-testid={skipSegment.kind === "recap" ? "skip-recap-button" : "skip-intro-button"}
          aria-label={`${skipSegment.label} (tasto S)`}
          sx={{ position: "absolute", right: { xs: 16, md: 44 },
            bottom: { xs: "calc(104px + env(safe-area-inset-bottom))", md: 132 }, zIndex: 15,
            display: "inline-flex", alignItems: "center", gap: 1,
            minHeight: { xs: 48, md: 54 }, pl: { xs: 2.25, md: 3 }, pr: { xs: 1.75, md: 2.25 },
            borderRadius: 999, border: "1px solid rgba(255,255,255,.55)",
            bgcolor: "rgba(8,8,11,.66)", backdropFilter: "blur(16px) saturate(160%)",
            color: "#fff", fontFamily: "inherit", fontSize: { xs: 15, md: 17 },
            fontWeight: 800, letterSpacing: .2, cursor: "pointer",
            boxShadow: "0 14px 36px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.22)",
            animation: skipUi?.phase === "out"
              ? "dgPlayerPopOut 260ms ease both"
              : "dgPlayerPopIn 340ms cubic-bezier(.2,.9,.25,1.2) both",
            pointerEvents: skipUi?.phase === "out" ? "none" : "auto",
            transition: "background-color .16s ease, border-color .16s ease, box-shadow .16s ease",
            "&:hover, &:focus-visible": { bgcolor: "rgba(229,9,20,.92)", borderColor: "rgba(255,255,255,.9)",
              boxShadow: "0 16px 40px rgba(229,9,20,.45), inset 0 1px 0 rgba(255,255,255,.35)" },
            "&:active": { transform: "scale(.97)" },
            "&:focus-visible": { outline: "2px solid #fff", outlineOffset: 3 } }}>
          {skipSegment.label}
          <SkipNextRoundedIcon aria-hidden="true" sx={{ fontSize: { xs: 24, md: 28 }, mr: -.5 }} />
        </Box>
      )}

      {nextCountdown !== null && hasNext && !fatalError && (
        <Box data-testid="next-episode-countdown" role="status" aria-live="polite"
          className="dg-player-pop"
          sx={{ position: "absolute", right: { xs: 12, md: 44 },
            bottom: { xs: "calc(96px + env(safe-area-inset-bottom))", md: 124 }, zIndex: 16,
            width: { xs: "min(340px, calc(100vw - 24px))", md: 392 }, borderRadius: 4, overflow: "hidden",
            bgcolor: "rgba(10,10,14,.94)", backdropFilter: "blur(22px) saturate(160%)",
            border: "1px solid rgba(255,255,255,.18)",
            boxShadow: "0 28px 70px rgba(0,0,0,.65), inset 0 1px 0 rgba(255,255,255,.14)", color: "#fff",
            animation: "dgPlayerPopIn 380ms cubic-bezier(.2,.9,.25,1.15) both" }}>
          <Box sx={{ position: "relative" }}>
            {nextInfo?.still
              ? <Box component="img" src={nextInfo.still} alt="" sx={{ width: "100%", aspectRatio: "16/9", objectFit: "cover", display: "block" }} />
              : <Box sx={{ width: "100%", aspectRatio: "16/9",
                  background: "linear-gradient(135deg, rgba(229,9,20,.55), rgba(20,20,28,.95) 65%)" }} />}
            <Box aria-hidden="true" sx={{ position: "absolute", inset: 0,
              background: "linear-gradient(to top, rgba(10,10,14,.96) 0%, rgba(10,10,14,.25) 45%, transparent 70%)" }} />
            <Box sx={{ position: "absolute", left: 16, right: 16, bottom: 12, display: "flex",
              alignItems: "flex-end", justifyContent: "space-between", gap: 2 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 11.5, fontWeight: 900, letterSpacing: 1.6,
                  color: "#ff7a80", textTransform: "uppercase" }}>
                  Prossimo episodio
                </Typography>
                <Typography sx={{ mt: .4, fontSize: { xs: 16, md: 18 }, fontWeight: 850, lineHeight: 1.25,
                  textShadow: "0 2px 10px rgba(0,0,0,.8)" }}>
                  {nextInfo ? `S${nextInfo.season}:E${nextInfo.episode}${nextInfo.name ? ` · ${nextInfo.name}` : ""}` : "Episodio successivo"}
                </Typography>
                {title && <Typography noWrap sx={{ mt: .2, fontSize: 13, color: "rgba(255,255,255,.78)" }}>{title}</Typography>}
              </Box>
              <Box aria-hidden="true" sx={{ position: "relative", flex: "0 0 auto", width: 52, height: 52 }}>
                <svg width="52" height="52" viewBox="0 0 52 52" style={{ transform: "rotate(-90deg)" }}>
                  <circle cx="26" cy="26" r="22" fill="rgba(0,0,0,.45)" stroke="rgba(255,255,255,.22)" strokeWidth="4" />
                  <circle cx="26" cy="26" r="22" fill="none" stroke="#e50914" strokeWidth="4"
                    strokeLinecap="round" strokeDasharray={2 * Math.PI * 22}
                    strokeDashoffset={2 * Math.PI * 22 * (1 - Math.max(nextCountdown, 0) / 3)}
                    style={{ transition: "stroke-dashoffset 1s linear" }} />
                </svg>
                <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center",
                  fontSize: 20, fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
                  {Math.max(nextCountdown, 0)}
                </Box>
              </Box>
            </Box>
          </Box>
          <Box sx={{ px: 2, pb: 2, pt: 1.5 }}>
            <Typography sx={{ fontSize: 13, color: "rgba(255,255,255,.72)" }}>
              Parte tra {Math.max(nextCountdown, 0)} {nextCountdown === 1 ? "secondo" : "secondi"}
            </Typography>
            <Stack direction="row" spacing={1.25} sx={{ mt: 1.5 }}>
              <Box component="button" type="button" autoFocus data-testid="next-episode-now"
                onClick={() => { nextFlowRef.current.cancelled = true; setNextCountdown(null); onNext?.(); }}
                sx={{ flex: 1.25, minHeight: 50, border: 0, borderRadius: 2, px: 2,
                  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: .75,
                  bgcolor: "#fff", color: "#000", fontFamily: "inherit", fontWeight: 850, fontSize: 15.5, cursor: "pointer",
                  transition: "background-color .16s ease, transform .16s ease",
                  "&:hover": { bgcolor: "rgba(255,255,255,.86)" }, "&:active": { transform: "scale(.98)" },
                  "&:focus-visible": { outline: "2px solid #e50914", outlineOffset: 2 } }}>
                <PlayArrowRoundedIcon aria-hidden="true" sx={{ fontSize: 24, ml: -.75 }} />
                Guarda ora
              </Box>
              <Box component="button" type="button" data-testid="next-episode-cancel"
                onClick={() => { nextFlowRef.current.cancelled = true; setNextCountdown(null); }}
                sx={{ flex: 1, minHeight: 50, borderRadius: 2, px: 2, bgcolor: "rgba(255,255,255,.10)",
                  color: "#fff", border: "1px solid rgba(255,255,255,.28)", fontFamily: "inherit",
                  fontWeight: 800, fontSize: 15, cursor: "pointer",
                  transition: "background-color .16s ease, transform .16s ease",
                  "&:hover": { bgcolor: "rgba(255,255,255,.18)" }, "&:active": { transform: "scale(.98)" },
                  "&:focus-visible": { outline: "2px solid #fff", outlineOffset: 2 } }}>
                Annulla
              </Box>
            </Stack>
          </Box>
        </Box>
      )}

      <Box data-testid="player-controls" sx={{ position: "absolute", left: 0, right: 0, bottom: 0, px: { xs: 1, md: 4 }, pb: { xs: 1.5, md: 2.5 }, pt: 8,
        background: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.4) 55%, rgba(0,0,0,0) 100%)",
        opacity: fatalError ? 0 : showOverlay ? 1 : 0, transform: showOverlay ? "translateY(0)" : "translateY(12px)", transition: "opacity 280ms ease, transform 280ms ease", pointerEvents: !fatalError && showOverlay ? "auto" : "none" }}>
        <Stack direction="row" alignItems="center" spacing={2}>
          <Slider
            data-testid="player-seekbar"
            aria-label="Avanzamento"
            min={0} max={Math.max(duration, 0.01)} step={0.5} value={Math.min(currentTime, duration || currentTime)}
            onChange={onSeekChange} onChangeCommitted={onSeekCommit}
            sx={{ color: "#e50914", height: 5, "& .MuiSlider-rail": { bgcolor: "rgba(255,255,255,0.3)", opacity: 1 }, "& .MuiSlider-thumb": { width: 14, height: 14, transition: "transform 120ms ease", "&:hover, &.Mui-focusVisible": { boxShadow: "0 0 0 8px rgba(229,9,20,0.25)" }, "&.Mui-active": { boxShadow: "0 0 0 12px rgba(229,9,20,0.25)" } } }}
          />
          <Typography data-testid="player-time" sx={{ color: "#fff", fontVariantNumeric: "tabular-nums", fontSize: 14, whiteSpace: "nowrap", minWidth: 96, textAlign: "right" }}>
            {formatTime(currentTime)} / {formatTime(duration)}
          </Typography>
        </Stack>

        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mt: 0.5, gap: 1 }}>
          <Stack direction="row" alignItems="center" spacing={{ xs: 0, sm: 0.5 }}>
            <Tooltip title={playing ? "Pausa (Spazio)" : "Riproduci (Spazio)"}>
              <IconButton onClick={togglePlay} data-testid="play-pause-button" aria-label={playing ? "Pausa" : "Riproduci"} sx={ctrlBtnSx}>
                {playing ? <PauseRoundedIcon sx={{ fontSize: 34 }} /> : <PlayArrowRoundedIcon sx={{ fontSize: 34 }} />}
              </IconButton>
            </Tooltip>
            <Tooltip title="Indietro 10s (←)">
              <IconButton onClick={() => skip(-SKIP_SECONDS)} data-testid="skip-back-button" aria-label="Indietro 10 secondi" sx={ctrlBtnSx}><Replay10RoundedIcon sx={{ fontSize: 30 }} /></IconButton>
            </Tooltip>
            <Tooltip title="Avanti 10s (→)">
              <IconButton onClick={() => skip(SKIP_SECONDS)} data-testid="skip-forward-button" aria-label="Avanti 10 secondi" sx={ctrlBtnSx}><Forward10RoundedIcon sx={{ fontSize: 30 }} /></IconButton>
            </Tooltip>
            <Stack direction="row" alignItems="center" sx={{ "&:hover .vol-slider, &:focus-within .vol-slider": { width: { xs: 0, sm: 96 }, opacity: { xs: 0, sm: 1 }, ml: { xs: 0, sm: 1 }, pointerEvents: { xs: "none", sm: "auto" } } }}>
              <Tooltip title={muted ? "Attiva audio (M)" : "Disattiva audio (M)"}>
                <IconButton onClick={toggleMute} data-testid="mute-button" aria-label="Volume" sx={{ ...ctrlBtnSx, zIndex: 1 }}><VolumeIcon sx={{ fontSize: 28 }} /></IconButton>
              </Tooltip>
              <Slider
                className="vol-slider" data-testid="volume-slider" aria-label="Volume" size="small"
                min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(_e, v) => changeVolume(Number(v))}
                sx={{ width: 0, opacity: 0, ml: 0, pointerEvents: "none", color: "#fff", transition: "width 220ms ease, opacity 220ms ease, margin 220ms ease", "& .MuiSlider-thumb": { width: 12, height: 12 } }}
              />
            </Stack>
          </Stack>

          <Stack direction="row" alignItems="center" spacing={{ xs: 0, sm: 0.5 }} sx={{ minWidth: 0 }}>
            {hasNext && onNext && (
              <Tooltip title="Episodio successivo">
                <IconButton onClick={onNext} data-testid="next-episode-button" aria-label="Episodio successivo" sx={ctrlBtnSx}><SkipNextRoundedIcon sx={{ fontSize: 32 }} /></IconButton>
              </Tooltip>
            )}

            {download && (
              <Tooltip title={downloadAllowed ? "Scarica" : "Scarica con Pro e Unlimited"}>
                <IconButton onClick={handleDownload} disabled={downloadBusy}
                  aria-label={downloadAllowed ? "Scarica questo contenuto" : "Scarica: incluso in Pro e Unlimited"}
                  data-testid="player-download" sx={ctrlBtnSx}>
                  {downloadBusy
                    ? <CircularProgress size={22} sx={{ color: "#fff" }} />
                    : downloadAllowed
                      ? <DownloadRoundedIcon sx={{ fontSize: 26 }} />
                      : <LockRoundedIcon sx={{ fontSize: 24, color: "#f5b301" }} />}
                </IconButton>
              </Tooltip>
            )}
            {showQualityButton && (
              <Box component="button" type="button" onClick={openMenu("quality")} sx={{
                ...qualityBtnSx, minWidth: { xs: 42, sm: 48 }, px: { xs: .25, sm: 1 }, display: "inline-flex", alignItems: "center", gap: .25,
                backdropFilter: "blur(10px)", whiteSpace: "nowrap",
              }} aria-label="Qualità video" aria-haspopup="menu" aria-expanded={menuOpen && menu.kind === "quality"} data-testid="quality-menu">
                {qualityButtonLabel}<KeyboardArrowUpRoundedIcon sx={{ fontSize: 16 }} />
              </Box>
            )}
            <Tooltip title="Riproduci dall’inizio">
              <IconButton onClick={restart} aria-label="Riproduci dall’inizio" data-testid="restart-button" sx={ctrlBtnSx}>
                <RestartAltRoundedIcon sx={{ fontSize: 26 }} />
              </IconButton>
            </Tooltip>
            {pipSupported && <Tooltip title={pip ? "Esci da Picture-in-Picture" : "Picture-in-Picture"}>
              <IconButton onClick={togglePip} aria-label={pip ? "Esci da Picture-in-Picture" : "Picture-in-Picture"}
                aria-pressed={pip} data-testid="pip-button" sx={ctrlBtnSx}>
                <PictureInPictureAltRoundedIcon sx={{ fontSize: 26 }} />
              </IconButton>
            </Tooltip>}
            <Tooltip title="Impostazioni">
              <IconButton onClick={openMenu("settings")} aria-label="Impostazioni" aria-haspopup="menu"
                aria-expanded={menuOpen && menu.kind !== "quality"} data-testid="settings-menu" sx={ctrlBtnSx}>
                <SettingsRoundedIcon sx={{ fontSize: 26 }} />
              </IconButton>
            </Tooltip>
            <Menu container={containerRef.current} anchorEl={menu?.anchor} open={menuOpen} onClose={closeMenu}
              anchorOrigin={{ vertical: "top", horizontal: "right" }} transformOrigin={{ vertical: "bottom", horizontal: "right" }}
              PaperProps={{ className: "watch-glass-menu", sx: {
                mb: 1, minWidth: menu?.kind === "quality" && premiumUpsell ? { xs: 248, sm: 272 } : { xs: 168, sm: 208 },
                maxWidth: "calc(100vw - 24px)", bgcolor: "rgba(9,9,12,.87)",
                backdropFilter: "blur(20px) saturate(150%)", color: "#fff",
                borderRadius: 2, border: "1px solid rgba(255,255,255,.14)",
              } }}>
              {menu?.kind === "quality" ? [
                ...allowedLevels.map((q) => row(`quality-option-${q.classHeight}`, q.label,
                  chosenLevel?.index === q.index,
                  () => { selectQuality(q.index); closeMenu(); })),
                premiumUpsell ? (
                  <MenuItem key="quality-premium-upsell" component="a" href="/premium"
                    data-testid="quality-premium-upsell"
                    aria-label={`Passa a Premium: ${premiumUpsell.headline}, da 3,99 euro al mese con lo Sconto Natale`}
                    sx={{
                      m: 1, mt: 1.25, p: 1.5, minHeight: 64, borderRadius: 2.5, whiteSpace: "normal",
                      color: "#fff", textDecoration: "none",
                      background: "linear-gradient(120deg, rgba(229,9,20,.92) 0%, rgba(140,10,24,.94) 46%, rgba(96,58,4,.96) 100%)",
                      border: "1px solid rgba(255,196,64,.55)",
                      boxShadow: "0 10px 28px rgba(229,9,20,.35), inset 0 1px 0 rgba(255,255,255,.28)",
                      transition: "transform .16s ease, box-shadow .16s ease, filter .16s ease",
                      "&:hover, &:focus-visible": {
                        background: "linear-gradient(120deg, rgba(244,24,36,.97) 0%, rgba(163,12,28,.97) 46%, rgba(122,74,6,.98) 100%)",
                        boxShadow: "0 14px 34px rgba(229,9,20,.45), inset 0 1px 0 rgba(255,255,255,.35)",
                        filter: "brightness(1.06)",
                      },
                      "&:active": { transform: "scale(.985)" },
                      "&.Mui-focusVisible": { outline: "2px solid #ffc440", outlineOffset: 2 },
                    }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, width: "100%" }}>
                      <Box aria-hidden="true" sx={{
                        flex: "0 0 auto", width: 40, height: 40, borderRadius: "50%",
                        display: "grid", placeItems: "center", color: "#1a1200",
                        background: "linear-gradient(145deg, #ffe08a, #f5b301 58%, #c47f02)",
                        boxShadow: "0 4px 14px rgba(245,179,1,.45), inset 0 1px 0 rgba(255,255,255,.7)",
                      }}>
                        <WorkspacePremiumRoundedIcon sx={{ fontSize: 24 }} />
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography component="span" sx={{ display: "block", fontSize: 14.5, fontWeight: 800, lineHeight: 1.2, letterSpacing: .1 }}>
                          {premiumUpsell.headline}
                        </Typography>
                        <Typography component="span" sx={{ display: "block", mt: .35, fontSize: 12, lineHeight: 1.3, color: "rgba(255,255,255,.86)" }}>
                          {premiumUpsell.subline}
                        </Typography>
                        <Typography component="span" sx={{
                          display: "inline-flex", alignItems: "center", gap: .25, mt: .8,
                          px: 1.1, py: .45, borderRadius: 999, fontSize: 12.5, fontWeight: 800,
                          color: "#1a1200", background: "linear-gradient(145deg, #ffe08a, #f5b301)",
                          boxShadow: "0 3px 10px rgba(0,0,0,.28)",
                        }}>
                          Passa a Premium · da 3,99 €/mese · Sconto Natale
                          <ChevronRightRoundedIcon sx={{ fontSize: 17, mr: -.5 }} aria-hidden="true" />
                        </Typography>
                      </Box>
                    </Box>
                  </MenuItem>
                ) : (
                  <MenuItem key="quality-plan-note" className="watch-menu-row" data-testid="quality-plan-note"
                    sx={{ fontSize: 12, opacity: .75, whiteSpace: "normal", lineHeight: 1.35 }}>
                    {qualityNote}
                  </MenuItem>
                ),
              ] : menu?.kind === "audio" ? [
                row("settings-back", "‹ Impostazioni", false, () => setMenu({ ...menu, kind: "settings" })),
                ...audioTracks.map((t) => row(`audio-option-${t.id}`, t.name, t.id === audioTrackId, () => selectAudioTrack(t.id))),
              ] : menu?.kind === "subtitles" ? [
                row("settings-back", "‹ Impostazioni", false, () => setMenu({ ...menu, kind: "settings" })),
                row("subtitle-off", "Disattivati", subtitleId === -1, () => pickSubtitle(-1)),
                ...subtitles.map((t) => row(`subtitle-option-${t.id}`, t.name, subtitleId === t.id, () => pickSubtitle(t.id))),
              ] : menu?.kind === "speed" ? [
                row("settings-back", "‹ Impostazioni", false, () => setMenu({ ...menu, kind: "settings" })),
                ...[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => row(`speed-${rate}`,
                  rate === 1 ? "Normale" : `${rate.toLocaleString("it-IT")}×`, speed === rate, () => pickSpeed(rate))),
              ] : menu?.kind === "settings" ? [
                <MenuItem key="audio" className="watch-menu-row" data-testid="settings-audio" disabled={!audioTracks.length}
                  onClick={() => setMenu({ ...menu, kind: "audio" })}>Lingua audio<span className="watch-menu-chevron" aria-hidden="true">›</span></MenuItem>,
                <MenuItem key="subtitles" className="watch-menu-row" data-testid="settings-subtitles" disabled={!subtitles.length}
                  onClick={() => setMenu({ ...menu, kind: "subtitles" })}>Sottotitoli<span className="watch-menu-chevron" aria-hidden="true">›</span></MenuItem>,
                <MenuItem key="speed" className="watch-menu-row" data-testid="settings-speed"
                  onClick={() => setMenu({ ...menu, kind: "speed" })}>Velocità · {speed.toLocaleString("it-IT")}×<span className="watch-menu-chevron" aria-hidden="true">›</span></MenuItem>,
              ] : null}
            </Menu>
            <Tooltip title={isFullscreen ? "Esci da schermo intero (F)" : "Schermo intero (F)"}>
              <IconButton onClick={toggleFullscreen} data-testid="fullscreen-button" aria-label="Schermo intero" sx={ctrlBtnSx}>
                {isFullscreen ? <FullscreenExitRoundedIcon sx={{ fontSize: 30 }} /> : <FullscreenRoundedIcon sx={{ fontSize: 30 }} />}
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
      </Box>
    </Box>
  );
}
