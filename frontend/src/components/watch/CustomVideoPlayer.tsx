// @ts-nocheck
/**
 * CustomVideoPlayer - native <video> player (no iframe).
 *  - HLS via hls.js (Chrome/Firefox/Edge) with native fallback (Safari/iOS); plain .mp4 supported too
 *  - Italian audio track auto-selected on MANIFEST_PARSED
 *  - Displays the resolution actually being played (4K UHD / 1440p / 1080p / 720p)
 *  - Manual HLS quality selector with Auto mode directly on the control bar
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
import TranslateRoundedIcon from "@mui/icons-material/TranslateRounded";
import ClosedCaptionRoundedIcon from "@mui/icons-material/ClosedCaptionRounded";
import CastRoundedIcon from "@mui/icons-material/CastRounded";
import CastConnectedRoundedIcon from "@mui/icons-material/CastConnectedRounded";
import { canUseNativeRemotePlayback } from "./remotePlayback";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { describeProblem, problemFromMediaError } from "src/utils/playbackErrors";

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
  maxBufferSize: 60 * 1000 * 1000,
  startFragPrefetch: true,
  capLevelToPlayerSize: false,
  abrEwmaDefaultEstimate: 2_000_000,
  abrBandWidthUpFactor: 0.8,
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
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w || !h) return null;

  let label;
  if (w >= 3000 || h >= 2000) label = "4K UHD";
  else if (w >= 2500 || h >= 1400) label = "1440p";
  else if (w >= 1800 || h >= 1000) label = "1080p";
  else if (w >= 1200 || h >= 700) label = "720p";
  else label = `${h}p`;

  return { label, width: w, height: h };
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
      bitrate: Number(level?.bitrate) || 0,
    };
    const existing = byResolution.get(key);
    if (!existing || candidate.bitrate > existing.bitrate) byResolution.set(key, candidate);
  });

  return [...byResolution.values()].sort((a, b) =>
    (b.height - a.height) || (b.width - a.width) || (b.bitrate - a.bitrate)
  );
}

const ctrlBtnSx = {
  color: "#fff", width: 44, height: 44,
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
  hasNext = false, onNext, onBack, onProgress, onEnded, onError, autoPlay = false,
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
  const [audioMenuAnchor, setAudioMenuAnchor] = useState(null);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [subtitleId, setSubtitleId] = useState(-1);
  const [subtitleMenuAnchor, setSubtitleMenuAnchor] = useState(null);
  const [remoteAvailable, setRemoteAvailable] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [remoteMessage, setRemoteMessage] = useState("");
  const [qualityLevels, setQualityLevels] = useState([]);
  const [selectedQuality, setSelectedQuality] = useState("auto");
  const [fatalError, setFatalError] = useState(null);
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

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return undefined;
    resumeAppliedRef.current = false;
    userRequestedPlayRef.current = false;
    setFatalError(null);
    setBuffering(true);
    setAudioTracks([]);
    setAudioTrackId(-1);
    setSubtitleTracks([]);
    setSubtitleId(-1);
    setSubtitleMenuAnchor(null);
    setAudioMenuAnchor(null);
    setQualityLevels([]);
    setSelectedQuality("auto");
    setVideoQuality(null);

    const useHls = type === "hls" || /\.m3u8(\?|$)/i.test(src) || /\/proxy\/hls/i.test(src);
    let hls = null;
    let recoveryTimer = null;
    const syncNativeSubtitles = () => {
      const tracks = Array.from(video.textTracks || []);
      setSubtitleTracks(tracks.flatMap((t, id) =>
        ["subtitles", "captions"].includes(t.kind) ? [{ id, name: t.label || t.language || `Traccia ${id + 1}`, lang: t.language || "" }] : []));
      setSubtitleId(tracks.findIndex(t => ["subtitles", "captions"].includes(t.kind) && t.mode === "showing"));
    };
    const syncNativeAudio = () => {
      const tracks = Array.from(video.audioTracks || []);
      setAudioTracks(tracks.map((t, id) => ({ id, name: t.label || t.language || `Traccia ${id + 1}`, lang: t.language || "" })));
      setAudioTrackId(tracks.findIndex(t => t.enabled));
    };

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
      const syncHlsSubtitles = () => {
        setSubtitleTracks((hls.subtitleTracks || []).map((t, id) => ({ id, name: t.name || t.lang || `Traccia ${id + 1}`, lang: t.lang || "" })));
        setSubtitleId(hls.subtitleDisplay ? hls.subtitleTrack : -1);
      };
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncHlsSubtitles);
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, syncHlsSubtitles);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        syncHlsSubtitles();
        const tracks = hls.audioTracks || [];
        setAudioTracks(tracks.map((t, i) => ({ id: i, name: t.name || t.lang || `Traccia ${i + 1}`, lang: t.lang || "" })));
        const italian = tracks.findIndex(isItalianTrack);
        if (italian >= 0) hls.audioTrack = italian;
        setAudioTrackId(italian >= 0 ? italian : hls.audioTrack);
        setQualityLevels(getSelectableQualityLevels(hls.levels || []));
        startAutoplay();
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
      for (const event of ["addtrack", "removetrack", "change"]) {
        video.textTracks?.addEventListener?.(event, syncNativeSubtitles);
        video.audioTracks?.addEventListener?.(event, syncNativeAudio);
      }
      video.addEventListener("loadedmetadata", syncNativeSubtitles);
      video.addEventListener("loadedmetadata", syncNativeAudio);
      video.src = src;
      if (autoPlay) {
        if (video.readyState >= 2) startAutoplay();
        else video.addEventListener("canplay", startAutoplay, { once: true });
      }
    }

    return () => {
      clearTimeout(recoveryTimer);
      clearTimeout(fatalErrorTimerRef.current);
      if (hls) { hls.destroy(); hlsRef.current = null; }
      for (const event of ["addtrack", "removetrack", "change"]) {
        video.textTracks?.removeEventListener?.(event, syncNativeSubtitles);
        video.audioTracks?.removeEventListener?.(event, syncNativeAudio);
      }
      video.removeEventListener("loadedmetadata", syncNativeSubtitles);
      video.removeEventListener("loadedmetadata", syncNativeAudio);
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
    const onLoadedMeta = () => { setDuration(video.duration || 0); applyResume(); updateVideoQuality(); };
    const onDuration = () => setDuration(video.duration || 0);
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
    };
    const onCanPlay = () => { clearFatalTimer(); setBuffering(false); updateVideoQuality(); };
    const onEnd = () => {
      clearFatalTimer();
      setPlaying(false);
      setBuffering(false);
      writeSavedTime(storageKey, video.duration || 0, video.duration || 0);
      onProgress?.(video.duration || 0, video.duration || 0);
      onEnded?.();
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
  }, [storageKey, resumeTarget, onProgress, onEnded, reportFatal, src, fatalError]);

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

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current; const v = videoRef.current;
    if (!el) return;
    if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else if (v?.webkitEnterFullscreen) v.webkitEnterFullscreen();
  }, []);

  const selectAudioTrack = useCallback((id) => {
    if (hlsRef.current) hlsRef.current.audioTrack = id;
    else {
      const tracks = Array.from(videoRef.current?.audioTracks || []);
      if (!tracks[id]) return;
      tracks.forEach((track, i) => { track.enabled = i === id; });
    }
    setAudioTrackId(id);
    setAudioMenuAnchor(null);
  }, []);

  // No external SDK or receiver registration: use the browser's own playback
  // picker only for the existing authorized, same-origin local MP4 library.
  useEffect(() => {
    const video = videoRef.current;
    setRemoteAvailable(false);
    setRemoteConnected(false);
    setRemoteMessage("");
    if (!video || !canUseNativeRemotePlayback(src, type, window.location.origin)) return undefined;
    const remote = video.remote;
    let active = true;
    let watchId;
    const sync = () => {
      if (!active) return;
      setRemoteConnected(remote?.state === "connected" || !!video.webkitCurrentPlaybackTargetIsWireless);
    };
    const airplayAvailability = (event) => {
      if (active) setRemoteAvailable(event.availability === "available");
    };
    if (typeof remote?.prompt === "function") {
      const availability = (available) => { if (active) setRemoteAvailable(available); };
      if (typeof remote.watchAvailability === "function") {
        remote.watchAvailability(availability).then(id => {
          if (active) watchId = id;
          else remote.cancelWatchAvailability?.(id).catch(() => {});
        }).catch(() => { if (active) setRemoteAvailable(true); });
      } else setRemoteAvailable(true);
      for (const event of ["connect", "connecting", "disconnect"]) remote.addEventListener(event, sync);
    } else if (typeof video.webkitShowPlaybackTargetPicker === "function") {
      video.addEventListener("webkitplaybacktargetavailabilitychanged", airplayAvailability);
      video.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", sync);
    }
    sync();
    return () => {
      active = false;
      if (watchId !== undefined) remote?.cancelWatchAvailability?.(watchId).catch(() => {});
      for (const event of ["connect", "connecting", "disconnect"]) remote?.removeEventListener(event, sync);
      video.removeEventListener("webkitplaybacktargetavailabilitychanged", airplayAvailability);
      video.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", sync);
    };
  }, [src, type]);

  const openRemotePlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !canUseNativeRemotePlayback(src, type, window.location.origin)) return;
    setRemoteMessage("");
    try {
      if (typeof video.remote?.prompt === "function") await video.remote.prompt();
      else if (typeof video.webkitShowPlaybackTargetPicker === "function") video.webkitShowPlaybackTargetPicker();
    } catch (error) {
      if (error?.name !== "NotAllowedError" && error?.name !== "AbortError") {
        setRemoteMessage("Trasmissione non disponibile. Controlla il dispositivo e la rete.");
      }
    }
  }, [src, type]);

  const selectSubtitle = useCallback((id) => {
    const hls = hlsRef.current;
    if (hls) {
      if (id !== -1 && !hls.subtitleTracks?.[id]) return;
      hls.subtitleDisplay = id !== -1;
      hls.subtitleTrack = id;
    } else {
      const tracks = Array.from(videoRef.current?.textTracks || []);
      if (id !== -1 && (!tracks[id] || !["subtitles", "captions"].includes(tracks[id].kind))) return;
      tracks.forEach((track, i) => {
        if (["subtitles", "captions"].includes(track.kind)) track.mode = i === id ? "showing" : "disabled";
      });
    }
    setSubtitleId(id);
    setSubtitleMenuAnchor(null);
    setControlsVisible(true);
  }, []);

  const selectQuality = useCallback((value) => {
    const hls = hlsRef.current;
    if (!hls) return;

    if (value === "auto") {
      hls.currentLevel = -1;
      hls.nextLevel = -1;
      setSelectedQuality("auto");
    } else {
      const levelIndex = Number(value);
      if (!Number.isInteger(levelIndex) || !hls.levels?.[levelIndex]) return;
      hls.currentLevel = levelIndex;
      hls.nextLevel = levelIndex;
      setSelectedQuality(levelIndex);
    }

    setControlsVisible(true);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && !audioMenuAnchor && !subtitleMenuAnchor) setControlsVisible(false);
    }, CONTROLS_HIDE_MS);
  }, [audioMenuAnchor, subtitleMenuAnchor]);

  useEffect(() => { wakeControls(); return () => clearTimeout(hideTimerRef.current); }, [wakeControls, playing]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;
      switch (e.key) {
        case " ": case "k": case "K": e.preventDefault(); togglePlay(); break;
        case "f": case "F": e.preventDefault(); toggleFullscreen(); break;
        case "m": case "M": e.preventDefault(); toggleMute(); break;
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
  }, [togglePlay, toggleFullscreen, toggleMute, skip, changeVolume, wakeControls, volume]);

  const onSeekChange = (_e, value) => { seekingRef.current = true; setCurrentTime(Number(value)); };
  const onSeekCommit = (_e, value) => {
    const v = videoRef.current;
    if (v) v.currentTime = Number(value);
    seekingRef.current = false;
    wakeControls();
  };

  const VolumeIcon = muted || volume === 0 ? VolumeOffRoundedIcon : volume < 0.5 ? VolumeDownRoundedIcon : VolumeUpRoundedIcon;
  const showOverlay = controlsVisible || !playing || !!fatalError || !!audioMenuAnchor || !!subtitleMenuAnchor;

  return (
    <Box
      ref={containerRef}
      data-testid="custom-video-player"
      data-controls={showOverlay ? "visible" : "hidden"}
      data-quality={videoQuality?.label || "unknown"}
      data-fatal-error={fatalError ? "true" : "false"}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
      onMouseLeave={() => { if (playing) setControlsVisible(false); }}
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
        style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", background: "#000" }}
      />

      {buffering && !fatalError && (
        <Box data-testid="player-buffering" sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
          <CircularProgress size={64} thickness={3} sx={{ color: "#e50914" }} />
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

      <Box sx={{ position: "absolute", top: 0, left: 0, right: 0, p: { xs: 2, md: 3 }, display: "flex", alignItems: "center", gap: 2,
        background: "linear-gradient(to bottom, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0) 100%)",
        opacity: fatalError ? 0 : showOverlay ? 1 : 0, transform: showOverlay ? "translateY(0)" : "translateY(-12px)", transition: "opacity 280ms ease, transform 280ms ease", pointerEvents: !fatalError && showOverlay ? "auto" : "none" }}>
        {onBack && (
          <IconButton onClick={onBack} data-testid="back-button" aria-label="Indietro"
            sx={{ ...ctrlBtnSx, width: 48, height: 48, bgcolor: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.2)", "&:hover": { bgcolor: "#e50914", borderColor: "transparent", transform: "scale(1.08)" } }}>
            <ArrowBackIcon />
          </IconButton>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography data-testid="player-title" noWrap sx={{ color: "#fff", fontWeight: 700, fontSize: { xs: 16, md: 22 }, textShadow: "0 2px 8px rgba(0,0,0,0.8)" }}>{title}</Typography>
          {subtitle && <Typography data-testid="player-episode" noWrap sx={{ color: "rgba(255,255,255,0.8)", fontSize: { xs: 13, md: 15 }, textShadow: "0 2px 8px rgba(0,0,0,0.8)" }}>{subtitle}</Typography>}
        </Box>
        {videoQuality && (
          <Tooltip title={`Risoluzione in riproduzione: ${videoQuality.width}×${videoQuality.height}`}>
            <Box
              data-testid="player-quality"
              aria-label={`Qualità video ${videoQuality.label}`}
              sx={{ ml: "auto", px: { xs: 0.9, md: 1.15 }, py: 0.35, borderRadius: "4px", color: "#fff", border: "1px solid rgba(255,255,255,0.75)", bgcolor: "rgba(0,0,0,0.38)", fontSize: { xs: 11, md: 12 }, lineHeight: 1.2, fontWeight: 800, letterSpacing: "0.04em", whiteSpace: "nowrap", textShadow: "0 1px 4px rgba(0,0,0,0.9)" }}
            >
              {videoQuality.label}
            </Box>
          </Tooltip>
        )}
      </Box>

      <Box data-testid="player-controls" sx={{ position: "absolute", left: 0, right: 0, bottom: 0, px: { xs: 2, md: 4 }, pb: { xs: 1.5, md: 2.5 }, pt: 8,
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

        <Stack data-testid="player-control-groups" direction="row" alignItems="center" justifyContent="space-between" sx={{ mt: 0.5, gap: 1, flexWrap: "wrap" }}>
          <Stack direction="row" alignItems="center" spacing={0.5}>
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
            <Stack direction="row" alignItems="center" sx={{ "&:hover .vol-slider": { width: 96, opacity: 1, ml: 1 } }}>
              <Tooltip title={muted ? "Attiva audio (M)" : "Disattiva audio (M)"}>
                <IconButton onClick={toggleMute} data-testid="mute-button" aria-label="Volume" sx={ctrlBtnSx}><VolumeIcon sx={{ fontSize: 28 }} /></IconButton>
              </Tooltip>
              <Slider
                className="vol-slider" data-testid="volume-slider" aria-label="Volume" size="small"
                min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(_e, v) => changeVolume(Number(v))}
                sx={{ width: 0, opacity: 0, ml: 0, color: "#fff", transition: "width 220ms ease, opacity 220ms ease, margin 220ms ease", "& .MuiSlider-thumb": { width: 12, height: 12 } }}
              />
            </Stack>
          </Stack>

          <Stack data-testid="player-secondary-controls" direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0, maxWidth: "100%", flexWrap: "wrap" }}>
            {hasNext && onNext && (
              <Tooltip title="Episodio successivo">
                <IconButton onClick={onNext} data-testid="next-episode-button" aria-label="Episodio successivo" sx={ctrlBtnSx}><SkipNextRoundedIcon sx={{ fontSize: 32 }} /></IconButton>
              </Tooltip>
            )}

            {qualityLevels.length > 0 && (
              <Box
                data-testid="quality-selector-bar"
                aria-label="Selezione qualità video"
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  maxWidth: { xs: 180, sm: 320, md: "none" },
                  overflowX: "auto",
                  overflowY: "hidden",
                  px: 0.25,
                  py: 0.25,
                  scrollbarWidth: "none",
                  "&::-webkit-scrollbar": { display: "none" },
                }}
              >
                <Box
                  component="button"
                  type="button"
                  onClick={() => selectQuality("auto")}
                  data-testid="quality-option-auto"
                  aria-pressed={selectedQuality === "auto"}
                  sx={{
                    ...qualityBtnSx,
                    ...(selectedQuality === "auto" ? {
                      bgcolor: "#fff",
                      color: "#000",
                      borderColor: "#fff",
                      "&:hover": { bgcolor: "rgba(255,255,255,0.88)", color: "#000", borderColor: "#fff" },
                    } : {}),
                  }}
                >
                  Auto
                </Box>

                {qualityLevels.map((q) => {
                  const active = selectedQuality === q.index;
                  return (
                    <Tooltip key={`${q.index}-${q.width}x${q.height}`} title={`${q.width}×${q.height}${q.bitrate ? ` · ${Math.round(q.bitrate / 100000) / 10} Mbps` : ""}`}>
                      <Box
                        component="button"
                        type="button"
                        onClick={() => selectQuality(q.index)}
                        data-testid={`quality-option-${q.height}`}
                        aria-pressed={active}
                        sx={{
                          ...qualityBtnSx,
                          ...(active ? {
                            bgcolor: "#fff",
                            color: "#000",
                            borderColor: "#fff",
                            "&:hover": { bgcolor: "rgba(255,255,255,0.88)", color: "#000", borderColor: "#fff" },
                          } : {}),
                        }}
                      >
                        {q.label}
                      </Box>
                    </Tooltip>
                  );
                })}
              </Box>
            )}

            {audioTracks.length > 1 && (
              <>
                <Tooltip title="Lingua audio">
                  <IconButton onClick={(e) => setAudioMenuAnchor(e.currentTarget)} data-testid="audio-track-button" aria-label="Lingua audio" sx={ctrlBtnSx}><TranslateRoundedIcon sx={{ fontSize: 26 }} /></IconButton>
                </Tooltip>
                <Menu anchorEl={audioMenuAnchor} open={!!audioMenuAnchor} onClose={() => setAudioMenuAnchor(null)}
                  anchorOrigin={{ vertical: "top", horizontal: "center" }} transformOrigin={{ vertical: "bottom", horizontal: "center" }}
                  PaperProps={{ sx: { bgcolor: "rgba(9,9,12,0.95)", color: "#fff", border: "1px solid rgba(255,255,255,0.1)", minWidth: 180 } }}>
                  {audioTracks.map((t) => (
                    <MenuItem key={t.id} selected={t.id === audioTrackId} onClick={() => selectAudioTrack(t.id)}
                      sx={{ "&.Mui-selected": { bgcolor: "rgba(229,9,20,0.25)" }, "&.Mui-selected:hover": { bgcolor: "rgba(229,9,20,0.35)" } }}>
                      {t.name}{t.lang ? ` (${t.lang})` : ""}
                    </MenuItem>
                  ))}
                </Menu>
              </>
            )}
            {subtitleTracks.length > 0 && (
              <>
                <Tooltip title="Sottotitoli">
                  <IconButton data-testid="subtitle-track-button" aria-label="Sottotitoli" aria-haspopup="menu" aria-expanded={!!subtitleMenuAnchor} onClick={(e) => setSubtitleMenuAnchor(e.currentTarget)} sx={ctrlBtnSx}><ClosedCaptionRoundedIcon sx={{ fontSize: 26, opacity: subtitleId === -1 ? 0.7 : 1 }} /></IconButton>
                </Tooltip>
                <Menu anchorEl={subtitleMenuAnchor} open={!!subtitleMenuAnchor} onClose={() => setSubtitleMenuAnchor(null)} anchorOrigin={{ vertical: "top", horizontal: "center" }} transformOrigin={{ vertical: "bottom", horizontal: "center" }} PaperProps={{ sx: { bgcolor: "rgba(9,9,12,0.95)", color: "#fff", minWidth: 180, maxWidth: "90vw" } }}>
                  <MenuItem data-testid="subtitle-option-off" selected={subtitleId === -1} onClick={() => selectSubtitle(-1)}>Disattivati</MenuItem>
                  {subtitleTracks.map(t => <MenuItem key={t.id} data-testid={`subtitle-option-${t.id}`} selected={subtitleId === t.id} onClick={() => selectSubtitle(t.id)}>{t.name}{t.lang ? ` (${t.lang})` : ""}</MenuItem>)}
                </Menu>
              </>
            )}
            {(remoteAvailable || remoteConnected) && (
              <Tooltip title={remoteConnected ? "Gestisci trasmissione" : "Trasmetti alla TV"}>
                <IconButton data-testid="remote-playback-button" aria-label={remoteConnected ? "Gestisci trasmissione" : "Trasmetti alla TV"} onClick={openRemotePlayback} sx={ctrlBtnSx}>
                  {remoteConnected ? <CastConnectedRoundedIcon /> : <CastRoundedIcon />}
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title={isFullscreen ? "Esci da schermo intero (F)" : "Schermo intero (F)"}>
              <IconButton onClick={toggleFullscreen} data-testid="fullscreen-button" aria-label="Schermo intero" sx={ctrlBtnSx}>
                {isFullscreen ? <FullscreenExitRoundedIcon sx={{ fontSize: 30 }} /> : <FullscreenRoundedIcon sx={{ fontSize: 30 }} />}
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
        {remoteMessage && <Typography role="status" sx={{ color: "#fff", fontSize: 12, mt: 1 }}>{remoteMessage}</Typography>}
      </Box>
    </Box>
  );
}
