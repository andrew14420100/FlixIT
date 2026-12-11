// @ts-nocheck
/**
 * WatchPage - native playback.
 * Reuses Hero/Detail stream warmup immediately, resolves only on a cold miss,
 * mounts the player as soon as a stream exists and persists Continue Watching.
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Box, IconButton, Typography, CircularProgress, Button } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ErrorOutlineIcon from "@mui/icons-material/Error";
import VideocamOffOutlinedIcon from "@mui/icons-material/VideocamOffOutlined";
import { MAIN_PATH } from "src/constant";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import CustomVideoPlayer from "src/components/watch/CustomVideoPlayer";
import { fetchTorrentSources, findTorrentHls, startTorrentStream, torrentSupported } from "src/torrent/torrentStream";
import { fetchWatchVideo, youtubeWatchUrl } from "src/utils/watchVideo";
import { describeProblem, problemFromError, problemFromStatus, worse } from "src/utils/playbackErrors";
import type { PlaybackProblem } from "src/utils/playbackErrors";

const LOCAL_STORAGE_KEY = "netflix_continue_watching";
const MIN_WATCH_SECONDS = 10;
const SAVE_INTERVAL_MS = 15000;
const RESUME_RESOLVE_TIMEOUT_MS = 500;
const RESUME_REWIND_SECONDS = 10;
const STREAM_TIMEOUT_MS = 30000;
const STREAM_CACHE_PREFIX = "watch_stream_cache:";

function readLocalProgress(tmdbId) {
  try {
    const items = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    return items.find((item) => item.tmdb_id === tmdbId) || null;
  } catch {
    return null;
  }
}

function logicalParts(mediaType, tmdbId, season, episode) {
  return {
    type: mediaType === "tv" ? "tv" : "movie",
    id: String(tmdbId),
    season: mediaType === "tv" ? String(season || 1) : "0",
    episode: mediaType === "tv" ? String(episode || 1) : "0",
  };
}

function cacheKeyFor(mediaType, tmdbId, season, episode) {
  const p = logicalParts(mediaType, tmdbId, season, episode);
  return `${p.type}:${p.id}:${p.season}:${p.episode}`;
}

function cacheStream(mediaType, tmdbId, season, episode, data) {
  if (!data?.stream) return;
  try {
    const key = cacheKeyFor(mediaType, tmdbId, season, episode);
    sessionStorage.setItem(
      STREAM_CACHE_PREFIX + key,
      JSON.stringify({
        stream: data.stream,
        type: data.type || "hls",
        source: data.source,
        savedAt: Date.now(),
      })
    );
  } catch {}
}

/**
 * Foglio di stile e script della scheda sotto il player (public/flixit-watch-*): servono solo qui.
 * Prima si caricavano su ogni pagina; lo script teneva attivo un MutationObserver su tutto il documento.
 */
function ensureWatchAssets() {
  if (typeof document === "undefined" || document.getElementById("dg-watch-css")) return;
  const base = process.env.PUBLIC_URL || "";
  const link = document.createElement("link");
  link.id = "dg-watch-css";
  link.rel = "stylesheet";
  link.href = base + "/flixit-watch-details.css";
  document.head.appendChild(link);
  const script = document.createElement("script");
  script.src = base + "/flixit-watch-layout.js";
  script.defer = true;
  document.head.appendChild(script);
}

export function Component() {
  useState(ensureWatchAssets);
  const { mediaType, id } = useParams();
  const [searchParams] = useSearchParams();
  const playerKey = [mediaType, id, searchParams.get("s") || "1", searchParams.get("e") || "1"].join("-");
  return <WatchPlayer key={playerKey} />;
}

function WatchPlayer() {
  const navigate = useNavigate();
  const { mediaType, id } = useParams<{ mediaType: string; id: string }>();
  const [searchParams] = useSearchParams();
  const { saveProgress } = useContinueWatching();

  const tmdbId = Number(id);
  const isValidTmdbId = Number.isInteger(tmdbId) && tmdbId > 0;
  const isTv = mediaType === "tv";
  const season = searchParams.get("s") || "1";
  const episode = searchParams.get("e") || "1";
  const startTimeParam = searchParams.get("t");
  const storageKey = isTv ? `${tmdbId}:s${season}e${episode}` : String(tmdbId);

  const [startAt, setStartAt] = useState<number | null>(() =>
    startTimeParam !== null ? Math.max(0, parseInt(startTimeParam, 10) || 0) : null
  );
  const [streamState, setStreamState] = useState<{
    status: string;
    stream?: string;
    type?: string;
    source?: string;
    message?: string;
    kind?: PlaybackProblem;
  }>({ status: "resolving" });
  // Incrementato da «Riprova»: rilancia la risoluzione della sorgente senza uscire dal player.
  const [retryAttempt, setRetryAttempt] = useState(0);
  // WebTorrent (sorgenti P2P autorizzate): stato del caricamento e stream attivo.
  const [torrentStatus, setTorrentStatus] = useState(null);
  const torrentRef = useRef(null);
  const [title, setTitle] = useState("");
  const [backdrop, setBackdrop] = useState("");
  const [episodeInfo, setEpisodeInfo] = useState({ name: "", hasNext: false });

  const metaRef = useRef({
    title: "",
    backdrop_path: "",
    poster_path: "",
    duration: isTv ? 2700 : 7200,
  });
  const playbackRef = useRef({
    currentTime: 0,
    duration: 0,
    hasEvents: false,
    lastSaved: 0,
  });
  const mountedAtRef = useRef(Date.now());

  const matchesEpisode = useCallback(
    (saved) =>
      !isTv ||
      ((saved.season ?? 1) === Number(season) &&
        (saved.episode ?? 1) === Number(episode)),
    [isTv, season, episode]
  );

  // Resume position is independent from stream resolution and therefore never
  // delays player mounting.
  useEffect(() => {
    if (!isValidTmdbId || startAt !== null) return;
    let cancelled = false;
    const local = readLocalProgress(tmdbId);
    const localProgress = local && matchesEpisode(local) ? Number(local.progress || 0) : 0;

    const finish = (progress) => {
      if (cancelled) return;
      const value = progress > 30
        ? Math.max(0, Math.floor(progress) - RESUME_REWIND_SECONDS)
        : 0;
      setStartAt(value);
    };

    const token = localStorage.getItem("user_token");
    if (!token) {
      finish(localProgress);
      return;
    }

    const fallback = window.setTimeout(
      () => finish(localProgress),
      RESUME_RESOLVE_TIMEOUT_MS
    );
    fetch(`/api/auth/watch-progress/${tmdbId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        window.clearTimeout(fallback);
        const remote = data && matchesEpisode(data) ? Number(data.progress || 0) : 0;
        if (data?.duration > 0) metaRef.current.duration = data.duration;
        finish(Math.max(localProgress, remote));
      })
      .catch(() => {
        window.clearTimeout(fallback);
        finish(localProgress);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
    };
  }, [tmdbId, startAt, matchesEpisode, isValidTmdbId]);

  // Stream resolution. A recent Hero/Detail prefetch is authoritative for this
  // short TTL and avoids a duplicate backend round-trip completely.
  useEffect(() => {
    if (!isValidTmdbId) return;

    const cached = null;
    if (cached?.stream) {
      cacheStream(mediaType, tmdbId, season, episode, cached);
      setStreamState({
        status: "ready",
        stream: cached.stream,
        type: cached.type || "hls",
        source: cached.source,
      });
      return;
    }

    setStreamState({ status: "resolving" });
    setTorrentStatus(null);
    let cancelled = false;
    let timedOut = false;
    const controller = new AbortController();
    const torrentAbort = new AbortController();
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, STREAM_TIMEOUT_MS);
    // Ogni esito passa da qui: le risposte di un episodio precedente (cancelled) non toccano lo stato attuale.
    const settle = (next) => { if (!cancelled) setStreamState(next); };
    const fail = (kind: PlaybackProblem, message?: string) => {
      if (kind === "cancelled") return;
      settle({ status: kind === "not_available" ? "unavailable" : "error", kind, message });
    };

    // Se la libreria non ha il video, prova le sorgenti P2P autorizzate. `previous` è l'esito della libreria:
    // un guasto temporaneo lì non deve trasformarsi in «nessun video» se anche qui non c'è nulla.
    const tryTorrentOr = async (previous: PlaybackProblem) => {
      let info;
      try {
        info = await fetchTorrentSources(isTv ? "tv" : "movie", tmdbId, season, episode, torrentAbort.signal);
      } catch (err) {
        if (cancelled) return;
        const kind = err?.status ? problemFromStatus(err.status) || "server_unreachable" : problemFromError(err, false);
        fail(worse(kind, previous));
        return;
      }
      if (cancelled) return;
      if (!info.enabled || !info.sources.length) { fail(previous); return; }
      const direct = info.sources.find((source) => source.hls_url);
      if (direct) {
        settle({ status: "ready", stream: direct.hls_url, type: "hls", source: "direct-hls" });
        return;
      }
      for (const source of info.sources) {
        try {
          const playlist = await findTorrentHls(source, torrentAbort.signal);
          if (cancelled) return;
          if (playlist) {
            settle({ status: "ready", stream: playlist, type: "hls", source: "torrent-hls" });
            return;
          }
        } catch {
          if (cancelled) return;
        }
      }
      if (!torrentSupported()) { fail("unsupported_format"); return; }
      setTorrentStatus({ phase: "metadata", peers: 0, speed: 0, progress: 0 });
      let lastError = null;
      for (const source of info.sources) {
        try {
          const stream = await startTorrentStream(source, {
            signal: torrentAbort.signal,
            onStatus: (next) => { if (!cancelled) setTorrentStatus(next); },
          });
          if (cancelled) { stream.destroy(); return; }
          torrentRef.current = stream;
          if (typeof window !== "undefined") window.__flixitTorrent = stream; // diagnostica (test)
          settle({ status: "ready", stream: stream.url, type: "mp4", source: "webtorrent" });
          return;
        } catch (err) {
          if (cancelled || err?.name === "AbortError") return;
          lastError = err;
        }
      }
      if (cancelled) return;
      setTorrentStatus(null);
      fail("server_unreachable", lastError?.message || "La sorgente P2P non è raggiungibile in questo momento.");
    };

    const resolveOwnSources = () => {
      const url = isTv
        ? `/api/local-video/resolve/tv/${tmdbId}/${season}/${episode}`
        : `/api/local-video/resolve/movie/${tmdbId}`;
      fetch(url, {
        signal: controller.signal,
        cache: "no-store",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${localStorage.getItem("user_token") || ""}`,
        },
      })
        .then(async (response) => {
          if (cancelled) return;
          const problem = problemFromStatus(response.status);
          if (problem === "auth") { fail("auth"); return; }
          if (problem) { void tryTorrentOr(problem); return; }
          const data = await response.json().catch(() => null);
          if (cancelled) return;
          if (data?.success && data.stream) {
            window.clearTimeout(timeout);
            cacheStream(mediaType, tmdbId, season, episode, data);
            settle({ status: "ready", stream: data.stream, type: data.type || "hls", source: data.source });
          } else {
            void tryTorrentOr(data?.reason === "temporary" ? "server_unreachable" : "not_available");
          }
        })
        .catch((error) => {
          if (cancelled) return;
          const kind = problemFromError(error, timedOut);
          if (kind === "timeout" || kind === "network_lost") { fail(kind); return; }
          void tryTorrentOr(kind);
        })
        .finally(() => window.clearTimeout(timeout));
    };

    // Prima il video YouTube collegato dal pannello admin; se non c'è, le fonti di sempre.
    fetchWatchVideo(isTv ? "tv" : "movie", tmdbId, season, episode, controller.signal)
      .then((youtubeId) => {
        if (cancelled) return;
        if (youtubeId) {
          window.clearTimeout(timeout);
          settle({ status: "ready", stream: youtubeId, type: "youtube", source: "youtube" });
        } else {
          resolveOwnSources();
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (problemFromError(error, timedOut) === "timeout") { fail("timeout"); return; }
        resolveOwnSources();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
      torrentAbort.abort();
      // Chiude il torrent e cancella i pezzi temporanei.
      torrentRef.current?.destroy?.();
      torrentRef.current = null;
    };
  }, [tmdbId, mediaType, isTv, season, episode, isValidTmdbId, retryAttempt]);

  // Metadata/artwork load in parallel with stream resolution.
  useEffect(() => {
    if (!isValidTmdbId) return;
    const controller = new AbortController();
    fetch(`/api/public/media-assets/${isTv ? "tv" : "movie"}/${tmdbId}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((asset) => {
        if (!asset) return;
        metaRef.current.title = asset.title || metaRef.current.title;
        setTitle(asset.title || "");
        const backdropPath = asset.backdrop_path || asset.titled_backdrop_path || "";
        const posterPath = asset.poster_path || "";
        metaRef.current.backdrop_path = backdropPath;
        metaRef.current.poster_path = posterPath;
        if (backdropPath) {
          setBackdrop(
            /^https?:\/\//i.test(backdropPath)
              ? backdropPath
              : `https://image.tmdb.org/t/p/original${backdropPath}`
          );
        }
        if (asset.runtime > 0) metaRef.current.duration = asset.runtime * 60;
      })
      .catch(() => {});
    return () => controller.abort();
  }, [tmdbId, isTv, isValidTmdbId]);

  useEffect(() => {
    if (!isValidTmdbId || !isTv) return;
    const controller = new AbortController();
    fetch(`/api/public/tv/${tmdbId}/season/${season}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const episodes = data?.episodes || [];
        const current = episodes.find((item) => item.episode_number === Number(episode));
        const hasNext = episodes.some((item) => item.episode_number === Number(episode) + 1);
        setEpisodeInfo({ name: current?.name || "", hasNext });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [tmdbId, isTv, season, episode, isValidTmdbId]);

  const persist = useCallback(() => {
    if (!isValidTmdbId) return;
    const playback = playbackRef.current;
    if (!playback.hasEvents) return;
    const elapsed = (Date.now() - mountedAtRef.current) / 1000;
    if (elapsed < MIN_WATCH_SECONDS && playback.currentTime < MIN_WATCH_SECONDS) return;

    let progress = playback.currentTime;
    const duration = playback.duration || metaRef.current.duration;
    if (duration > 0) progress = Math.min(progress, duration);
    playback.lastSaved = progress;

    saveProgress({
      tmdb_id: tmdbId,
      media_type: isTv ? "tv" : "movie",
      progress: Math.max(0, Math.floor(progress)),
      duration: Math.floor(duration),
      title: metaRef.current.title || `${isTv ? "Serie TV" : "Film"} ${tmdbId}`,
      backdrop_path: metaRef.current.backdrop_path,
      poster_path: metaRef.current.poster_path,
      ...(isTv && { season: Number(season), episode: Number(episode) }),
    });
  }, [tmdbId, isTv, season, episode, saveProgress, isValidTmdbId]);

  const handlePlayerProgress = useCallback((currentTime, duration) => {
    const playback = playbackRef.current;
    playback.currentTime = currentTime;
    if (duration > 0) playback.duration = duration;
    playback.hasEvents = true;
  }, []);

  useEffect(() => {
    const interval = window.setInterval(persist, SAVE_INTERVAL_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("beforeunload", persist);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("beforeunload", persist);
      document.removeEventListener("visibilitychange", onHide);
      persist();
    };
  }, [persist]);

  useEffect(() => {
    if (!isValidTmdbId || !mediaType) return;
    fetch("/api/public/record-view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tmdb_id: tmdbId, media_type: mediaType }),
    }).catch(() => {});
  }, [tmdbId, mediaType, isValidTmdbId]);

  const goToNextEpisode = useCallback(() => {
    persist();
    navigate(
      `/${MAIN_PATH.watch}/tv/${tmdbId}?s=${season}&e=${Number(episode) + 1}`,
      { replace: true }
    );
  }, [persist, navigate, tmdbId, season, episode]);

  const handleEnded = useCallback(() => {
    persist();
    if (isTv && episodeInfo.hasNext) goToNextEpisode();
  }, [persist, isTv, episodeInfo.hasNext, goToNextEpisode]);

  const handleGoBack = useCallback(() => {
    persist();
    if (window.history.length > 1) navigate(-1);
    else navigate("/", { replace: true });
  }, [persist, navigate]);

  const handleGoHome = () => navigate("/");
  const handlePlayerError = useCallback(() => {
    // HLS recovery remains inside CustomVideoPlayer; do not replace the player
    // with a transient full-screen error on recoverable media events.
  }, []);

  if (!isValidTmdbId) {
    return (
      <Box
        sx={{
          width: "100vw",
          height: "100vh",
          bgcolor: "#0a0a0a",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <ErrorOutlineIcon sx={{ fontSize: 80, color: "#e50914", mb: 3 }} />
        <Typography variant="h4" sx={{ mb: 2, fontWeight: 600 }}>
          Contenuto non disponibile
        </Typography>
        <Button
          variant="contained"
          onClick={handleGoHome}
          startIcon={<ArrowBackIcon />}
          data-testid="go-home-button"
          sx={{
            bgcolor: "#e50914",
            color: "#fff",
            px: 4,
            py: 1.5,
            borderRadius: 1,
            fontWeight: 600,
            "&:hover": { bgcolor: "#c40812" },
          }}
        >
          Torna alla Home
        </Button>
      </Box>
    );
  }

  const subtitle = isTv
    ? `S${season}:E${episode}${episodeInfo.name ? ` ${episodeInfo.name}` : ""}`
    : "";
  const playerReady = streamState.status === "ready";
  const problemKind = streamState.kind || (streamState.status === "unavailable" ? "not_available" : "server_unreachable");
  const problem = { kind: problemKind, ...describeProblem({ kind: problemKind, message: streamState.message }) };
  const effectiveStartAt = startAt ?? 0;

  const backButton = (
    <Box sx={{ position: "absolute", top: 20, left: 20, zIndex: 100 }}>
      <IconButton
        onClick={handleGoBack}
        data-testid="back-button"
        aria-label="Indietro"
        sx={{
          bgcolor: "rgba(0,0,0,0.7)",
          backdropFilter: "blur(10px)",
          color: "#fff",
          border: "1px solid rgba(255,255,255,0.2)",
          width: 48,
          height: 48,
          transition: "background-color 0.3s ease, transform 0.3s ease",
          "&:hover": {
            bgcolor: "#e50914",
            borderColor: "transparent",
            transform: "scale(1.1)",
          },
        }}
      >
        <ArrowBackIcon />
      </IconButton>
    </Box>
  );

  return (
    <Box
      data-testid="watch-page"
      sx={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        bgcolor: "#000",
        zIndex: 9999,
      }}
    >
      {streamState.status === "resolving" && (
        <Box
          data-testid="watch-loading"
          sx={{
            position: "absolute",
            inset: 0,
            bgcolor: "#0a0a0a",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          {backdrop && (
            <Box
              component="img"
              src={backdrop}
              alt=""
              data-testid="watch-loading-backdrop"
              decoding="async"
              sx={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: 0.35,
                filter: "blur(2px)",
                animation: "flixFadeIn 600ms ease both",
              }}
            />
          )}
          <Box
            sx={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(to top, rgba(10,10,10,0.95), rgba(10,10,10,0.4))",
            }}
          />
          {backButton}
          <CircularProgress
            sx={{ color: "#e50914", mb: 3, position: "relative" }}
            size={60}
          />
          <Typography variant="h6" sx={{ color: "#fff", mb: 1, position: "relative" }}>
            Preparazione riproduzione...
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "rgba(255,255,255,0.5)", position: "relative" }}
          >
            {title ? `${title} - ` : ""}
            {isTv ? `Stagione ${season} - Episodio ${episode}` : "Film"}
          </Typography>
          {torrentStatus ? (
            <Typography
              variant="caption"
              data-testid="watch-torrent-status"
              sx={{ color: "rgba(255,255,255,0.45)", mt: 1, position: "relative" }}
            >
              {torrentStatus.phase === "metadata" ? "Connessione alla rete P2P" : "Buffering"}
              {" · "}{torrentStatus.peers} {torrentStatus.peers === 1 ? "fonte" : "fonti"}
              {torrentStatus.speed ? ` · ${(torrentStatus.speed / 1048576).toFixed(1)} MB/s` : ""}
            </Typography>
          ) : null}
        </Box>
      )}

      {playerReady && streamState.source === "youtube" && (
        <Box sx={{ position: "absolute", inset: 0, bgcolor: "#000" }} data-testid="watch-youtube">
          <Box
            component="iframe"
            key={`${storageKey}-${streamState.stream}`}
            src={youtubeWatchUrl(streamState.stream, effectiveStartAt)}
            title={title || (isTv ? "Serie TV" : "Film")}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
          />
          {backButton}
        </Box>
      )}

      {playerReady && streamState.source !== "youtube" && (
        <CustomVideoPlayer
          key={`${storageKey}-${streamState.stream}`}
          src={streamState.stream}
          type={streamState.type}
          storageKey={storageKey}
          startAt={effectiveStartAt}
          autoPlay={true}
          title={title || (isTv ? "Serie TV" : "Film")}
          subtitle={subtitle}
          poster={
            metaRef.current.backdrop_path
              ? /^https?:\/\//i.test(metaRef.current.backdrop_path)
                ? metaRef.current.backdrop_path
                : `https://image.tmdb.org/t/p/original${metaRef.current.backdrop_path}`
              : undefined
          }
          hasNext={isTv && episodeInfo.hasNext}
          onNext={goToNextEpisode}
          onBack={handleGoBack}
          onProgress={handlePlayerProgress}
          onEnded={handleEnded}
          onError={handlePlayerError}
        />
      )}

      {(streamState.status === "unavailable" || streamState.status === "error") && (
        <Box
          data-testid="stream-unavailable"
          data-kind={problem.kind}
          sx={{
            position: "absolute",
            inset: 0,
            bgcolor: "#0a0a0a",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
            px: 3,
          }}
        >
          {backButton}
          <VideocamOffOutlinedIcon
            sx={{ fontSize: 84, color: "rgba(255,255,255,0.35)", mb: 3 }}
          />
          <Typography
            variant="h4"
            data-testid="stream-problem-title"
            sx={{ color: "#fff", fontWeight: 700, mb: 1.5, textAlign: "center" }}
          >
            {problem.title}
          </Typography>
          <Typography
            variant="body1"
            sx={{
              color: "rgba(255,255,255,0.6)",
              mb: 4,
              textAlign: "center",
              maxWidth: 520,
            }}
          >
            {problem.message}
          </Typography>
          <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", justifyContent: "center" }}>
          {problem.retry && (
            <Button
              variant="outlined"
              onClick={() => setRetryAttempt((n) => n + 1)}
              data-testid="watch-retry"
              autoFocus
              sx={{ color: "#fff", borderColor: "rgba(255,255,255,0.5)", px: 4, py: 1.5, fontWeight: 600,
                    "&:hover": { borderColor: "#fff", bgcolor: "rgba(255,255,255,0.06)" } }}
            >
              Riprova
            </Button>
          )}
          {problem.kind === "auth" && (
            <Button
              variant="outlined"
              onClick={() => navigate(`/accedi?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)}
              data-testid="watch-login"
              sx={{ color: "#fff", borderColor: "rgba(255,255,255,0.5)", px: 4, py: 1.5, fontWeight: 600 }}
            >
              Accedi
            </Button>
          )}
          <Button
            variant="contained"
            onClick={handleGoBack}
            startIcon={<ArrowBackIcon />}
            data-testid="unavailable-back-button"
            sx={{
              bgcolor: "#e50914",
              color: "#fff",
              px: 4,
              py: 1.5,
              borderRadius: 1,
              fontWeight: 600,
              "&:hover": { bgcolor: "#c40812" },
            }}
          >
            Indietro
          </Button>
          </Box>
        </Box>
      )}
    </Box>
  );
}

Component.displayName = "WatchPage";
