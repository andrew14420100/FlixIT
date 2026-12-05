// @ts-nocheck
/**
 * Dove Guardarlo Detail Page v3 "Cinematica" - router entry point (/browse/:mediaType/:id).
 * Hero con logo, info, azioni e crediti; sotto: episodi (serie), trailer e video, titoli simili.
 * Stili: pages/detail/detail-cinematic.css (prefisso dc-).
 */
import { useWatchVideoAvailable } from "src/utils/watchVideo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Box from "@mui/material/Box";
import { MAIN_PATH } from "src/constant";
import useLocalAvailability from "src/hooks/useLocalAvailability";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import useDetailData from "./detail/useDetailData";
import useSimilarTitles from "./detail/useSimilarTitles";
import useTitleExtras from "./detail/useTitleExtras";
import useUserTitleState from "./detail/useUserTitleState";
import CinematicHero from "./detail/CinematicHero";
import { openWhereToWatch } from "src/components/whereToWatch/WhereToWatch";
import { useTorrentAvailable } from "src/torrent/torrentStream";
import CinematicVideos from "./detail/CinematicVideos";
import CinematicEpisodes from "./detail/CinematicEpisodes";
import DetailSimilar from "./detail/DetailSimilar";
import DetailComing from "./detail/DetailComing";
import { API_URL, warmPlayback } from "./detail/detailUtils";
import "./detail/detail-page.css";
import "./detail/detail-cinematic.css";

const AVAILABILITY_CACHE_PREFIX = "flixit:availability:v2-strict-it:";
const AVAILABILITY_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export async function loader() {
  return null;
}

function parseMediaId(raw) {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function availabilityKey(typeSlug, mediaId) {
  return AVAILABILITY_CACHE_PREFIX + typeSlug + ":" + mediaId;
}

function readAvailability(typeSlug, mediaId) {
  if (typeof window === "undefined" || !mediaId) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(availabilityKey(typeSlug, mediaId)) || "null");
    if (!parsed?.state || !parsed?.savedAt) return null;
    if (Date.now() - Number(parsed.savedAt) > AVAILABILITY_CACHE_MAX_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAvailability(typeSlug, mediaId, state) {
  if (!mediaId || (state !== "available" && state !== "unavailable")) return;
  try {
    localStorage.setItem(availabilityKey(typeSlug, mediaId), JSON.stringify({ state, savedAt: Date.now() }));
  } catch {}
}

/** Messaggio a comparsa in basso ("<Titolo> attualmente non disponibile"). */
function useNotice() {
  const [notice, setNotice] = useState(null);
  const timer = useRef(0);
  const show = useCallback((next) => {
    window.clearTimeout(timer.current);
    setNotice({ ...next, key: Date.now() });
    timer.current = window.setTimeout(() => setNotice(null), next.title ? 6500 : 4000);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setNotice(null);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { notice, show, hide };
}

export function Component() {
  const { mediaType, id } = useParams();
  const navigate = useNavigate();
  const mediaId = parseMediaId(id);
  const validType = mediaType === "tv" || mediaType === "movie";
  const typeSlug = mediaType === "tv" ? "tv" : "movie";

  const data = useDetailData(typeSlug, validType ? mediaId : 0);
  const extras = useTitleExtras(typeSlug, validType ? mediaId : 0);
  const isLocallyAvailable = useLocalAvailability();
  const { notice, show: showNotice, hide: hideNotice } = useNotice();
  const showError = useCallback((text) => showNotice({ text }), [showNotice]);
  const userState = useUserTitleState(typeSlug, validType ? mediaId : 0, data.detail, showError);
  const [videoActive, setVideoActive] = useState(false);

  const [italianAvailability, setItalianAvailability] = useState(() => {
    if (!validType || !mediaId) return "unavailable";
    return readAvailability(typeSlug, mediaId)?.state || "available";
  });

  useEffect(() => {
    window.scrollTo(0, 0);
    setVideoActive(false);
    hideNotice();
  }, [mediaId, typeSlug, hideNotice]);

  useEffect(() => {
    if (!validType || !mediaId) {
      setItalianAvailability("unavailable");
      return undefined;
    }
    let alive = true;
    let running = false;
    const cached = readAvailability(typeSlug, mediaId);
    setItalianAvailability(cached?.state || "available");

    const check = async () => {
      if (running) return;
      running = true;
      try {
        const response = await fetch(API_URL + "/api/public/availability/" + typeSlug + "/" + mediaId, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        const payload = response.ok ? await response.json() : null;
        if (!alive || !payload?.catalog_loaded) return;
        const next = payload.available === true ? "available" : "unavailable";
        writeAvailability(typeSlug, mediaId, next);
        setItalianAvailability(next);
      } catch {
        // Dato di sincronizzazione: un errore temporaneo non sostituisce mai la pagina gia' visibile.
      } finally {
        running = false;
      }
    };

    const firstCheck = window.setTimeout(check, cached ? 1200 : 0);
    const timer = window.setInterval(check, 90 * 1000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearTimeout(firstCheck);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [mediaId, typeSlug, validType]);

  // Titolo della scheda del browser (la versione per Google la scrive la funzione Cloudflare).
  useEffect(() => {
    if (!data.title) return undefined;
    const year = String(data.detail?.release_date || data.detail?.first_air_date || "").slice(0, 4);
    const before = document.title;
    document.title = `Dove guardare ${data.title}${year ? ` (${year})` : ""} in streaming in Italia | doveguardarlo`;
    return () => { document.title = before; };
  }, [data.title, data.detail]);

  const similar = useSimilarTitles({
    typeSlug,
    mediaId: validType ? mediaId : 0,
    genreId: data.primaryGenreId,
    enabled: !!data.detail && italianAvailability === "available",
  });

  // Film: riprende dal punto salvato. Serie: dall'episodio di "Continua a guardare", altrimenti S1:E1.
  const playbackTarget = useMemo(() => ({
    ready: true,
    season: Math.max(1, Number(data.season || 1)),
    episode: Math.max(1, Number(data.episode || 1)),
    resumeValid: !!data.hasRealProgress,
  }), [data.season, data.episode, data.hasRealProgress]);

  const safeData = useMemo(() => {
    if (!data.isTV) return data;
    return {
      ...data,
      season: playbackTarget.season,
      episode: playbackTarget.episode || 1,
      hasRealProgress: playbackTarget.resumeValid,
    };
  }, [data, playbackTarget]);

  const canPlay = validType && !!mediaId
    && italianAvailability === "available"
    && isLocallyAvailable(typeSlug, mediaId);

  const warm = useCallback(() => {
    if (data.isTV && !playbackTarget.ready) return Promise.resolve(null);
    return warmPlayback(typeSlug, mediaId, playbackTarget.season, playbackTarget.episode);
  }, [data.isTV, typeSlug, mediaId, playbackTarget]);

  useEffect(() => {
    if (!canPlay || !data.detail) return undefined;
    if (data.isTV && !playbackTarget.ready) return undefined;
    const timer = window.setTimeout(() => { void warm(); }, 80);
    return () => window.clearTimeout(timer);
  }, [canPlay, data.detail, data.isTV, playbackTarget.ready, warm]);

  const showUnavailable = useCallback(() => {
    showNotice({ title: data.title || "Questo titolo" });
  }, [showNotice, data.title]);

  // «Guarda»: titoli con una sorgente WebTorrent autorizzata (funzione disattivabile) o con un
  // video YouTube collegato dal pannello admin.
  const torrentAvailable = useTorrentAvailable(typeSlug, validType ? mediaId : 0);
  const youtubeVideo = useWatchVideoAvailable(typeSlug, validType ? mediaId : 0);
  const watchTorrent = useCallback(() => {
    window.scrollTo(0, 0);
    const first = youtubeVideo.available && !torrentAvailable ? youtubeVideo : { season: 1, episode: 1 };
    navigate("/" + MAIN_PATH.watch + "/" + typeSlug + "/" + mediaId + (typeSlug === "tv" ? `?s=${first.season}&e=${first.episode}` : ""));
  }, [navigate, typeSlug, mediaId, youtubeVideo, torrentAvailable]);

  const showWhereToWatch = useCallback(() => {
    openWhereToWatch({ mediaType: typeSlug, id: mediaId, title: data.title, backdrop: data.backdropUrl });
  }, [typeSlug, mediaId, data.title, data.backdropUrl]);

  const playEpisode = useCallback((season, episode) => {
    if (!canPlay) {
      showUnavailable();
      return;
    }
    void warmPlayback(typeSlug, mediaId, season, episode);
    window.scrollTo(0, 0);
    navigate("/" + MAIN_PATH.watch + "/tv/" + mediaId + "?s=" + season + "&e=" + episode);
  }, [canPlay, showUnavailable, typeSlug, mediaId, navigate]);

  if (!mediaId || !validType) {
    return (
      <div className="dp-state" data-testid="detail-invalid">
        <div>
          <p>Titolo non trovato.</p>
          <Link to="/">Torna alla Home</Link>
        </div>
      </div>
    );
  }

  if (italianAvailability === "unavailable") {
    return (
      <div className="dp-state" data-testid="detail-not-italian">
        <div>
          <p>Questo titolo non è ancora disponibile con doppiaggio italiano.</p>
          <Link to="/">Torna alla Home</Link>
        </div>
      </div>
    );
  }

  if (!data.detail) {
    if (data.detailError) {
      return (
        <div className="dp-state" data-testid="detail-error">
          <div>
            <p>Impossibile caricare questo titolo.</p>
            <Link to="/">Torna alla Home</Link>
          </div>
        </div>
      );
    }
    return (
      <Box className="dc-page" data-testid="detail-loading" aria-busy="true" sx={{ pt: { xs: "64px", md: "80px" } }}>
        <div className="dc-hero dc-hero--skeleton" />
      </Box>
    );
  }

  return (
    <Box
      component="main"
      className="dc-page"
      data-testid="detail-page"
      data-media-type={typeSlug}
      sx={{ pt: { xs: "64px", md: "80px" } }}
    >
      <CinematicHero
        data={safeData}
        extras={extras}
        inList={userState.inList}
        liked={userState.liked}
        onWhereToWatch={showWhereToWatch}
        onWatch={torrentAvailable || youtubeVideo.available ? watchTorrent : null}
        onToggleList={userState.toggleList}
        onToggleLike={userState.toggleLike}
        paused={videoActive}
      />

      <DetailComing typeSlug={typeSlug} mediaId={mediaId} title={data.title} />

      <div className="dc-body">
        {data.isTV ? (
          <CinematicEpisodes
            mediaId={mediaId}
            detail={data.detail}
            progressItem={data.hasRealProgress ? data.progressItem : null}
            initialSeason={playbackTarget.season}
            fallbackStill={data.backdropUrl}
            onPlayEpisode={playEpisode}
          />
        ) : null}

        <CinematicVideos
          mediaType={typeSlug}
          mediaId={mediaId}
          directItems={data.trailerItems}
          videos={extras.videos}
          backdropUrl={data.backdropUrl}
          onActiveChange={setVideoActive}
        />
      </div>

      {similar.items?.length || similar.loading ? (
        <section className="dc-similar dc-reveal" data-testid="detail-similar">
          <DetailSimilar items={similar.items} loading={similar.loading} isTV={data.isTV} />
        </section>
      ) : null}

      <div className="dc-toast-host" role="status" aria-live="polite">
        {notice ? (
          <div key={notice.key} className={"dc-toast" + (notice.title ? " dc-toast--rich" : "")} data-testid="detail-notice">
            {notice.title ? (
              <>
                {data.backdropUrl ? (
                  <span className="dc-toast__art" aria-hidden="true" style={{ backgroundImage: "url(" + JSON.stringify(data.backdropUrl) + ")" }} />
                ) : null}
                <span className="dc-toast__body">
                  <span className="dc-toast__eyebrow"><ScheduleRoundedIcon sx={{ fontSize: 16 }} />Presto su doveguardarlo</span>
                  <span className="dc-toast__title"><strong>{notice.title}</strong> attualmente non disponibile</span>
                  <span className="dc-toast__text">
                    {userState.inList
                      ? "È nella tua lista: lo ritroverai lì appena arriva."
                      : "Aggiungilo alla tua lista per ritrovarlo appena arriva."}
                  </span>
                </span>
                {!userState.inList ? (
                  <button
                    type="button"
                    className="dc-toast__action"
                    onClick={() => { void userState.toggleList(); hideNotice(); }}
                    data-testid="detail-notice-add"
                  >
                    + La mia lista
                  </button>
                ) : null}
                <span className="dc-toast__timer" aria-hidden="true" />
              </>
            ) : (
              <span className="dc-toast__title">{notice.text}</span>
            )}
            <button type="button" className="dc-toast__close" aria-label="Chiudi avviso" onClick={hideNotice}>
              <CloseRoundedIcon sx={{ fontSize: 20 }} />
            </button>
          </div>
        ) : null}
      </div>
    </Box>
  );
}

export default Component;
