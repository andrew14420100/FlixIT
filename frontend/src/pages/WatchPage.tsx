// @ts-nocheck
/**
 * WatchPage - native playback.
 * Reuses Hero/Detail stream warmup immediately, resolves only on a cold miss,
 * mounts the player as soon as a stream exists and persists Continue Watching.
 */
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { firstAvailableEpisode } from "src/utils/firstEpisode";
import { markersComplete, mergeMarkers, nextAvailableEpisode } from "src/utils/episodeFlow";
import { useState, useEffect, useRef, useCallback } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Box, IconButton, Typography, CircularProgress, Button } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ErrorOutlineIcon from "@mui/icons-material/Error";
import VideocamOffOutlinedIcon from "@mui/icons-material/VideocamOffOutlined";
import { MAIN_PATH } from "src/constant";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import CustomVideoPlayer from "src/components/watch/CustomVideoPlayer";
import { fetchTorrentSources } from "src/torrent/torrentStream";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED, formatAvailableAt } from "src/utils/premiumAccess";

import { describeProblem, problemFromError, problemFromStatus } from "src/utils/playbackErrors";
import type { PlaybackProblem } from "src/utils/playbackErrors";

const LOCAL_STORAGE_KEY = "netflix_continue_watching";
const MIN_WATCH_SECONDS = 10;
const SAVE_INTERVAL_MS = 15000;
const RESUME_RESOLVE_TIMEOUT_MS = 500;
const RESUME_REWIND_SECONDS = 10;
const STREAM_TIMEOUT_MS = 30000;
// Marker intro/crediti: la prima GET avvia il rilevamento automatico sul
// backend; finché manca intro o crediti si ricontrolla ogni ~13s, al
// massimo per ~4 minuti dall'apertura dell'episodio, così "Salta intro"
// compare appena il rilevamento finisce senza ricaricare la pagina.
const MARKERS_POLL_MS = 13000;
const MARKERS_POLL_MAX_MS = 4 * 60 * 1000;
// Cache marker per episodio (sopravvive a cambio episodio e rientro nella
// pagina): il pulsante Salta intro non deve sparire e ricomparire perché
// lo stato riparte da null o un polling risponde incompleto.
const markersCache = new Map();


function readLocalProgress(tmdbId) {
  try {
    const items = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    return items.find((item) => item.tmdb_id === tmdbId) || null;
  } catch {
    return null;
  }
}

// Il foglio di stile del player si carica solo nella pagina di riproduzione.
function ensureWatchAssets() {
  if (typeof document === "undefined" || document.getElementById("dg-watch-css")) return;
  const base = process.env.PUBLIC_URL || "";
  const link = document.createElement("link");
  link.id = "dg-watch-css";
  link.rel = "stylesheet";
  link.href = base + "/flixit-watch-details.css";
  document.head.appendChild(link);
}

export function Component() {
  useState(ensureWatchAssets);
  const { mediaType, id } = useParams();
  const [searchParams] = useSearchParams();
  // La chiave NON include stagione/episodio: cambiando episodio la pagina e
  // il contenitore del player restano montati, così lo schermo intero (che
  // vive sul contenitore) non si chiude mai durante il passaggio.
  const playerKey = [mediaType, id].join("-");
  const catalog = useHlsCatalog();
  const item = catalog.get(mediaType, id);
  const season = Number(searchParams.get("s") || 1);
  const episode = Number(searchParams.get("e") || 1);
  if (item && mediaType === "tv" && !item.episodes[season]?.includes(episode)) {
    // Link senza episodio o a un episodio non caricato (es. serie che parte
    // dalla stagione 2): vai al primo episodio disponibile.
    const first = firstAvailableEpisode(item.episodes);
    if (first) return <Navigate replace to={"/" + MAIN_PATH.watch + "/tv/" + id + "?s=" + first.season + "&e=" + first.episode} />;
  }
  if (!item || (mediaType === "tv" && !item.episodes[season]?.includes(episode))) {
    return <div role="status" style={{padding:"20vh 6%",color:"white"}}>{catalog.isPending ? "Caricamento…" : catalog.isError ? "Catalogo temporaneamente non disponibile." : "Contenuto non disponibile."} <a href="/">Home</a></div>;
  }
  return <WatchPlayer key={playerKey} nextEpisode={mediaType === "tv" ? nextAvailableEpisode(item.episodes, season, episode) : null} />;
}

function WatchPlayer({ nextEpisode }) {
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
  const [title, setTitle] = useState("");
  const [backdrop, setBackdrop] = useState("");
  const [episodeInfo, setEpisodeInfo] = useState({ name: "" });
  const [nextInfo, setNextInfo] = useState(null);
  const [markers, setMarkers] = useState(() => markersCache.get(storageKey) || null);
  // Una volta montato, il player non si smonta più tra un episodio e l'altro:
  // durante la risoluzione della nuova sorgente resta a schermo (in
  // fullscreen se c'era) con lo spinner, invece di distruggere l'elemento
  // fullscreen e far uscire l'utente.
  const [playerMounted, setPlayerMounted] = useState(false);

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
    // Episodio a cui appartengono currentTime/duration: il salvataggio deve
    // scrivere su questo, non sull'episodio già cambiato in URL.
    ownerKey: storageKey,
    ownerSeason: Number(season),
    ownerEpisode: Number(episode),
  });
  const mountedAtRef = useRef(Date.now());
  const episodeKeyRef = useRef(storageKey);
  const persistRef = useRef(null);

  // Cambio episodio senza rimontare: azzera lo stato del vecchio episodio.
  // Dichiarato prima degli altri effetti così resume/stream ripartono puliti.
  useEffect(() => {
    if (episodeKeyRef.current === storageKey) return;
    persistRef.current?.();
    episodeKeyRef.current = storageKey;
    playbackRef.current = {
      currentTime: 0, duration: 0, hasEvents: false, lastSaved: 0,
      ownerKey: storageKey, ownerSeason: Number(season), ownerEpisode: Number(episode),
    };
    mountedAtRef.current = Date.now();
    setStartAt(startTimeParam !== null ? Math.max(0, parseInt(startTimeParam, 10) || 0) : null);
    setEpisodeInfo({ name: "" });
    setNextInfo(null);
    setMarkers(markersCache.get(storageKey) || null);
  }, [storageKey, season, episode, startTimeParam]);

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

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const timeout = window.setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
    setStreamState({status:"resolving"});
    fetchTorrentSources(mediaType, tmdbId, season, episode, controller.signal)
      .then(info => {
        if (cancelled) return;
        if (info.earlyAccess?.locked) {
          setStreamState({status:"early", earlyAccess: info.earlyAccess});
          return;
        }
        const direct = info.sources.find(source => source.hls_url);
        setStreamState(direct ? {status:"ready", stream:direct.hls_url, type:"hls", source:"direct-hls"}
          : {status:"unavailable", kind:"not_available"});
      })
      .catch(error => {
        if (!cancelled) setStreamState({status:"error", kind:problemFromStatus(error?.status) || problemFromError(error, controller.signal.aborted)});
      })
      .finally(() => window.clearTimeout(timeout));
    return () => { cancelled = true; window.clearTimeout(timeout); controller.abort(); };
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
    const loadSeason = (number) => fetch(`/api/public/tv/${tmdbId}/season/${number}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null)).catch(() => null);
    loadSeason(season).then((data) => {
      const current = (data?.episodes || []).find((item) => item.episode_number === Number(episode));
      setEpisodeInfo({ name: current?.name || "" });
      if (!nextEpisode) { setNextInfo(null); return; }
      const describe = (episodes) => {
        const next = (episodes || []).find((item) => item.episode_number === nextEpisode.episode);
        setNextInfo({ ...nextEpisode, name: next?.name || "",
          still: next?.still_path ? `https://image.tmdb.org/t/p/w500${next.still_path}` : "" });
      };
      if (nextEpisode.season === Number(season)) describe(data?.episodes);
      else loadSeason(nextEpisode.season).then((nextData) => describe(nextData?.episodes));
    });
    return () => controller.abort();
  }, [tmdbId, isTv, season, episode, isValidTmdbId, nextEpisode]);

  // Polling limitato dei marker (vedi MARKERS_POLL_*): si ferma appena intro
  // e crediti ci sono, al cambio episodio o dopo ~4 minuti. Mai infinito:
  // se il rilevamento non trova niente, il player usa la stima crediti e
  // nessun pulsante Salta intro.
  useEffect(() => {
    if (!isValidTmdbId || !isTv) return undefined;
    let cancelled = false;
    let timer = null;
    const openedAt = Date.now();
    const load = async () => {
      let data = null;
      try {
        const response = await fetch(`/api/public/tv/${tmdbId}/${season}/${episode}/markers`, { cache: "no-store" });
        data = response.ok ? await response.json() : null;
      } catch { data = null; }
      if (cancelled) return;
      // Fusione monotona: un polling incompleto o fallito non cancella mai
      // marker già noti (era la causa del pulsante che lampeggiava).
      const merged = mergeMarkers(markersCache.get(storageKey) || null, data);
      if (merged) {
        markersCache.set(storageKey, merged);
        setMarkers((current) => (current === merged ? current : merged));
      }
      if (markersComplete(merged)) return;
      if (Date.now() - openedAt < MARKERS_POLL_MAX_MS) timer = window.setTimeout(load, MARKERS_POLL_MS);
    };
    load();
    return () => { cancelled = true; if (timer) window.clearTimeout(timer); };
  }, [tmdbId, isTv, season, episode, isValidTmdbId, storageKey]);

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
      ...(isTv && { season: playback.ownerSeason, episode: playback.ownerEpisode }),
    });
  }, [tmdbId, isTv, saveProgress, isValidTmdbId]);

  persistRef.current = persist;

  const handlePlayerProgress = useCallback((currentTime, duration) => {
    const playback = playbackRef.current;
    playback.currentTime = currentTime;
    if (duration > 0) playback.duration = duration;
    playback.hasEvents = true;
    playback.ownerKey = storageKey;
    playback.ownerSeason = Number(season);
    playback.ownerEpisode = Number(episode);
  }, [storageKey, season, episode]);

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
  }, [tmdbId, mediaType, isValidTmdbId, season, episode]);

  useEffect(() => {
    if (streamState.status === "ready") setPlayerMounted(true);
  }, [streamState.status]);

  const goToNextEpisode = useCallback(() => {
    if (!nextEpisode) return;
    persist();
    navigate(
      `/${MAIN_PATH.watch}/tv/${tmdbId}?s=${nextEpisode.season}&e=${nextEpisode.episode}`,
      { replace: true }
    );
  }, [persist, navigate, tmdbId, nextEpisode]);

  // Il passaggio automatico lo gestisce il player con countdown annullabile
  // di 3 secondi; qui si salva solo il progresso.
  const handleEnded = useCallback(() => { persist(); }, [persist]);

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
      {streamState.status === "resolving" && !playerMounted && (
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
        </Box>
      )}

      {(playerReady || playerMounted) && (
        <CustomVideoPlayer
          src={playerReady ? streamState.stream : null}
          loadError={!playerReady && streamState.status !== "resolving" ? problem : null}
          onRetryLoad={problem.retry ? () => setRetryAttempt((n) => n + 1) : null}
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
          hasNext={isTv && !!nextEpisode}
          nextInfo={nextInfo}
          markers={markers}
          download={{ mediaType, tmdbId, season: Number(season), episode: Number(episode) }}
          onNext={goToNextEpisode}
          onBack={handleGoBack}
          onProgress={handlePlayerProgress}
          onEnded={handleEnded}
          onError={handlePlayerError}
        />
      )}

      {(streamState.status === "unavailable" || streamState.status === "error" || streamState.status === "early") && !playerMounted && (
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
            {streamState.status === "early" ? EARLY_LABEL_UNLIMITED : problem.title}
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
            {streamState.status === "early"
              ? `Questo contenuto è appena stato aggiunto: con Unlimited lo guardi subito, prime 24 ore solo per loro. Per il tuo piano ${EARLY_LABEL_AFTER.toLowerCase()}: disponibile ${formatAvailableAt(streamState.earlyAccess?.available_at)}.`
              : problem.message}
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
          {streamState.status === "early" && (
            <Button
              variant="contained"
              onClick={() => navigate("/premium")}
              data-testid="watch-early-upsell"
              sx={{ bgcolor: "#f5b301", color: "#1a1200", px: 4, py: 1.5, fontWeight: 800,
                    "&:hover": { bgcolor: "#ffc440" } }}
            >
              Guarda ora con Unlimited
            </Button>
          )}
          {problem.kind === "auth" && streamState.status !== "early" && (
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
