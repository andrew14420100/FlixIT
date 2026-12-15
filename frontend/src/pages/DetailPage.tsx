// @ts-nocheck
/**
 * Dove Guardarlo Detail Page v3 "Cinematica" - router entry point (/browse/:mediaType/:id).
 * Hero con logo, info, azioni e crediti; sotto: episodi (serie), trailer e video, titoli simili.
 * Stili: pages/detail/detail-cinematic.css (prefisso dc-).
 */
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { firstAvailableEpisode, hasEpisode } from "src/utils/firstEpisode";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Box from "@mui/material/Box";
import { MAIN_PATH } from "src/constant";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import useDetailData from "./detail/useDetailData";
import useSimilarTitles from "./detail/useSimilarTitles";
import useTitleExtras from "./detail/useTitleExtras";
import useUserTitleState from "./detail/useUserTitleState";
import CinematicHero from "./detail/CinematicHero";

import CinematicVideos from "./detail/CinematicVideos";
import CinematicEpisodes from "./detail/CinematicEpisodes";
import DetailSimilar from "./detail/DetailSimilar";
import DetailComing from "./detail/DetailComing";
import "./detail/detail-page.css";
import "./detail/detail-cinematic.css";
import "./detail/detail-mobile.css";
import "./detail/detail-hero-v2.css";
import { useCurrentUser } from "src/hooks/useCurrentUser";
import { isEarlyAccessActive, planEntitlements } from "src/utils/premiumAccess";

export async function loader() {
  return null;
}

function parseMediaId(raw) {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : 0;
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
  const catalog = useHlsCatalog();
  const item = catalog.get(mediaType, parseMediaId(id));
  if (!item) {
    if (catalog.isPending) return <DetailSkeleton />;
    return <div className="dp-state" role="status">{catalog.isError ? "Catalogo temporaneamente non disponibile." : "Titolo non disponibile."} <Link to="/">Home</Link></div>;
  }
  return <TitleDetail key={mediaType + ":" + id} episodes={item.episodes} qualityHeight={item.height} addedAt={item.added_at}
    earlyUntil={item.early_until} earlyEpisodes={item.early_episodes} />;
}

/** Skeleton scheda: stessa sagoma della hero (titolo, meta, CTA), mai testo isolato. */
function DetailSkeleton() {
  return (
    <Box className="dc-page" data-testid="detail-loading" role="status" aria-label="Caricamento della scheda" aria-busy="true" sx={{ pt: { xs: "64px", md: "80px" } }}>
      <div className="dc-hero dc-hero--skeleton" aria-hidden="true">
        <span className="dc-skeleton-line dc-skeleton-line--title" />
        <span className="dc-skeleton-line dc-skeleton-line--meta" />
        <span className="dc-skeleton-line dc-skeleton-line--copy" />
        <span className="dc-skeleton-actions"><i /><i /></span>
      </div>
    </Box>
  );
}

function TitleDetail({ episodes, qualityHeight, addedAt, earlyUntil, earlyEpisodes }) {
  const { mediaType, id } = useParams();
  const navigate = useNavigate();
  const mediaId = parseMediaId(id);
  const validType = mediaType === "tv" || mediaType === "movie";
  const typeSlug = mediaType === "tv" ? "tv" : "movie";

  const isAllowed = useHlsCatalog().includes;
  const data = useDetailData(typeSlug, validType ? mediaId : 0);
  const extras = useTitleExtras(typeSlug, validType ? mediaId : 0);

  const { notice, show: showNotice, hide: hideNotice } = useNotice();
  const showError = useCallback((text) => showNotice({ text }), [showNotice]);
  const userState = useUserTitleState(typeSlug, validType ? mediaId : 0, data.detail, showError);
  const [videoActive, setVideoActive] = useState(false);


  useEffect(() => {
    window.scrollTo(0, 0);
    setVideoActive(false);
    hideNotice();
  }, [mediaId, typeSlug, hideNotice]);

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
    enabled: !!data.detail,
  });

  // Film: riprende dal punto salvato. Serie: dall'episodio di "Continua a
  // guardare" se disponibile, altrimenti dal primo episodio presente in
  // catalogo (la serie può partire da una stagione successiva alla prima).
  const firstEpisode = useMemo(() => firstAvailableEpisode(episodes), [episodes]);
  const playbackTarget = useMemo(() => {
    const resumeValid = !!data.hasRealProgress && hasEpisode(episodes, data.season, data.episode);
    const target = resumeValid
      ? { season: Number(data.season), episode: Number(data.episode) }
      : firstEpisode || { season: 1, episode: 1 };
    return { ready: true, ...target, resumeValid };
  }, [data.season, data.episode, data.hasRealProgress, episodes, firstEpisode]);

  const safeData = useMemo(() => {
    if (!data.isTV) return data;
    return {
      ...data,
      seasonsCount: Object.keys(episodes).length,
      season: playbackTarget.season,
      episode: playbackTarget.episode || 1,
      hasRealProgress: playbackTarget.resumeValid,
    };
  }, [data, playbackTarget, episodes]);

  // Accesso anticipato: nelle prime 24 ore guarda/scarica solo Unlimited
  // (e admin). Per gli altri la scheda resta visibile, Guarda è un upsell.
  const { user: currentUser } = useCurrentUser();
  const entitlements = planEntitlements(currentUser || null);
  const targetEarlyUntil = typeSlug === "tv"
    ? earlyEpisodes?.[playbackTarget.season + ":" + playbackTarget.episode] || null
    : earlyUntil || null;
  const targetEarlyActive = isEarlyAccessActive(targetEarlyUntil);
  const targetEarlyLocked = targetEarlyActive && !entitlements.earlyAccess;
  const episodeEarlyLocked = useCallback((season, episode) => {
    const until = earlyEpisodes?.[season + ":" + episode];
    return isEarlyAccessActive(until) && !entitlements.earlyAccess;
  }, [earlyEpisodes, entitlements.earlyAccess]);

  const watchTorrent = useCallback(() => {
    if (targetEarlyLocked) { navigate("/premium"); return; }
    window.scrollTo(0, 0);
    navigate("/" + MAIN_PATH.watch + "/" + typeSlug + "/" + mediaId +
      (typeSlug === "tv" ? "?s=" + playbackTarget.season + "&e=" + playbackTarget.episode : ""));
  }, [navigate, typeSlug, mediaId, playbackTarget, targetEarlyLocked]);

  const playEpisode = useCallback((season, episode) => {
    if (!episodes[season]?.includes(episode)) return;
    if (episodeEarlyLocked(season, episode)) { navigate("/premium"); return; }
    window.scrollTo(0, 0);
    navigate("/" + MAIN_PATH.watch + "/tv/" + mediaId + "?s=" + season + "&e=" + episode);
  }, [episodes, mediaId, navigate, episodeEarlyLocked]);

  // I film non hanno la tab Episodi: si parte da Trailer, mai nessuna attiva.
  const [activeTab, setActiveTab] = useState(typeSlug === "tv" ? "episodi" : "trailer");
  // Tab agganciate sotto l'header: la barra diventa opaca anche nella fascia
  // dell'header (isole trasparenti), così episodi e testi non scorrono dietro.
  const [tabsStuck, setTabsStuck] = useState(false);
  const tabsSentinelRef = useRef(null);
  const detailReady = !!data.detail;
  useEffect(() => {
    const sentinel = tabsSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setTabsStuck(!entry.isIntersecting && entry.boundingClientRect.top < 65),
      { rootMargin: "-65px 0px 0px 0px", threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [detailReady]);
  const goToSection = useCallback((tabId, elementId) => {
    setActiveTab(tabId);
    document.getElementById(elementId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // La tab attiva segue lo scorrimento: è la sezione che sta sotto la
  // sotto-nav sticky (header 80px + tab ~50px), non solo l'ultima toccata.
  useEffect(() => {
    const sections = [
      ["episodi", "dc-section-episodi"],
      ["trailer", "dc-section-trailer"],
      ["consigliati", "dc-section-consigliati"],
    ]
      .map(([tabId, elementId]) => ({ tabId, el: document.getElementById(elementId) }))
      .filter((section) => section.el);
    if (!sections.length || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const hit = sections.find((section) => section.el === entry.target);
            if (hit) setActiveTab(hit.tabId);
          }
        });
      },
      { rootMargin: "-150px 0px -55% 0px", threshold: 0 }
    );
    sections.forEach((section) => observer.observe(section.el));
    return () => observer.disconnect();
  }, [data.isTV, similar.items?.length, similar.loading]);
  const episodesCount = useMemo(
    () => Object.values(episodes || {}).reduce((sum, list) => sum + (list?.length || 0), 0),
    [episodes]
  );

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
    return <DetailSkeleton />;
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
        onWatch={watchTorrent}
        onToggleList={userState.toggleList}
        onToggleLike={userState.toggleLike}
        paused={videoActive}
        qualityHeight={qualityHeight}
        addedAt={addedAt}
        episodesCount={episodesCount}
        playback={playbackTarget}
        earlyUntil={targetEarlyUntil}
        earlyActive={targetEarlyActive}
        earlyLocked={targetEarlyLocked}
        download={{ mediaType: typeSlug, tmdbId: mediaId,
          season: playbackTarget.season, episode: playbackTarget.episode }}
        onTrailer={() => goToSection("trailer", "dc-section-trailer")}
      />

      <div ref={tabsSentinelRef} className="dc-tabs-sentinel" aria-hidden="true" />
      <nav className={"dc-tabs" + (data.isTV ? " dc-tabs--tv" : "") + (tabsStuck ? " is-stuck" : "")} aria-label="Sezioni della scheda" data-testid="detail-tabs">
        {data.isTV ? (
          <button type="button" className={"dc-tab" + (activeTab === "episodi" ? " is-active" : "")}
            aria-current={activeTab === "episodi" ? "true" : undefined}
            onClick={() => goToSection("episodi", "dc-section-episodi")}>Episodi</button>
        ) : null}
        <button type="button" className={"dc-tab" + (activeTab === "trailer" ? " is-active" : "")}
          aria-current={activeTab === "trailer" ? "true" : undefined}
          onClick={() => goToSection("trailer", "dc-section-trailer")}>Trailer e video</button>
        <button type="button" className={"dc-tab" + (activeTab === "consigliati" ? " is-active" : "")}
          aria-current={activeTab === "consigliati" ? "true" : undefined}
          onClick={() => goToSection("consigliati", "dc-section-consigliati")}>Consigliati</button>
      </nav>

      <DetailComing typeSlug={typeSlug} mediaId={mediaId} title={data.title} />

      <div className="dc-body">
        {data.isTV ? (
          <div id="dc-section-episodi" className="dc-anchor">
          <CinematicEpisodes
            mediaId={mediaId}
            detail={data.detail}
            progressItem={data.hasRealProgress ? data.progressItem : null}
            initialSeason={firstEpisode?.season || 1}
            availableEpisodes={episodes}
            fallbackStill={data.backdropUrl}
            qualityHeight={qualityHeight}
            earlyEpisodes={earlyEpisodes}
            earlyLockedFor={episodeEarlyLocked}
            seriesTitle={data.title}
            onPlayEpisode={playEpisode}
          />
          </div>
        ) : null}

        <div id="dc-section-trailer" className="dc-anchor">
        <CinematicVideos
          mediaType={typeSlug}
          mediaId={mediaId}
          directItems={data.trailerItems}
          videos={extras.videos}
          backdropUrl={data.backdropUrl}
          onActiveChange={setVideoActive}
        />
        </div>
      </div>

      {similar.items?.length || similar.loading ? (
        <section id="dc-section-consigliati" className="dc-similar dc-reveal dc-anchor" data-testid="detail-similar">
          <DetailSimilar items={(similar.items || []).filter(isAllowed)} loading={similar.loading} isTV={data.isTV} />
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
