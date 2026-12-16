// @ts-nocheck
/** Episodi della serie (TMDB, in italiano): pillole stagione + elenco episodi disponibili. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINT_URL } from "src/constant";
import Play from "@mui/icons-material/PlayArrowRounded";
import Check from "@mui/icons-material/CheckRounded";
import ExpandMore from "@mui/icons-material/ExpandMoreRounded";
import Close from "@mui/icons-material/CloseRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import DownloadButton from "src/components/DownloadButton";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED, formatAvailableAt, isEarlyAccessActive } from "src/utils/premiumAccess";
import "./episodes.css";

const STILL_BASE = "https://image.tmdb.org/t/p/";

function formatRuntime(minutes) {
  const total = Number(minutes || 0);
  if (!total) return "";
  if (total < 60) return total + " min";
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? h + " h " + m + " min" : h + " h";
}

function formatAirDate(value) {
  if (!value) return "";
  const date = new Date(value + "T00:00:00");
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

function qualityLabel(height) {
  const h = Number(height || 0);
  if (!h) return "";
  if (h >= 2160) return "4K";
  return h + "p";
}

export default function CinematicEpisodes({ mediaId, detail, progressItem, initialSeason, availableEpisodes, fallbackStill, qualityHeight, onPlayEpisode, earlyEpisodes, earlyLockedFor, seriesTitle }) {
  const seasons = useMemo(
    () => (detail?.seasons || []).filter((season) => Number(season?.season_number) > 0 && Number(season?.episode_count || 0) > 0 && !!availableEpisodes?.[season.season_number]?.length),
    [detail?.seasons, availableEpisodes]
  );
  const firstSeason = Number(seasons[0]?.season_number || 1);
  const wanted = seasons.some((season) => Number(season.season_number) === Number(initialSeason))
    ? Number(initialSeason)
    : firstSeason;
  const [selected, setSelected] = useState(wanted);
  const [brokenStills, setBrokenStills] = useState(() => new Set());
  useEffect(() => setSelected(wanted), [mediaId, wanted]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef(null);
  const pickerButtonRef = useRef(null);
  useEffect(() => { setPickerOpen(false); }, [mediaId]);
  useEffect(() => {
    if (!pickerOpen) return undefined;
    const onPointer = (event) => {
      if (!pickerRef.current?.contains(event.target)) setPickerOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") { setPickerOpen(false); pickerButtonRef.current?.focus({ preventScroll: true }); }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    // La stagione attiva è già in vista nel pannello (scroll interno soltanto:
    // scrollIntoView su mobile faceva saltare la pagina a fine elenco).
    const panel = pickerRef.current?.querySelector(".dce__picker-panel");
    const active = panel?.querySelector('[aria-selected="true"]');
    if (panel && active) panel.scrollTop = Math.max(0, active.offsetTop - panel.clientHeight / 2);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  const query = useQuery({
    queryKey: ["dc-tv-season-v1", mediaId, selected],
    queryFn: async ({ signal }) => {
      const url = API_ENDPOINT_URL + "/tv/" + mediaId + "/season/" + selected + "?language=it-IT";
      const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("tmdb " + response.status);
      return response.json();
    },
    enabled: !!mediaId && !!selected && seasons.length > 0,
    staleTime: 6 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const episodes = useMemo(
    () => (query.data?.episodes || []).filter((episode) => availableEpisodes?.[selected]?.includes(Number(episode.episode_number))),
    [query.data, selected, availableEpisodes]
  );

  if (!seasons.length) return null;

  const availableCount = availableEpisodes?.[selected]?.length || episodes.length;
  const selectedSeason = seasons.find((season) => Number(season.season_number) === selected);
  const seasonYear = String(selectedSeason?.air_date || "").slice(0, 4);
  const quality = qualityLabel(qualityHeight);

  const progressSeason = Number(progressItem?.season || 0);
  const progressEpisode = Number(progressItem?.episode || 0);
  const progressRatio = Number(progressItem?.duration || 0) > 0
    ? Math.min(1, Number(progressItem?.progress || 0) / Number(progressItem.duration))
    : 0;
  const remainingMinutes = progressRatio > 0 && Number(progressItem?.duration || 0) > 0
    ? Math.max(1, Math.round((Number(progressItem.duration) - Number(progressItem.progress || 0)) / 60))
    : 0;

  const onPickerKeyDown = (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const options = Array.from(pickerRef.current?.querySelectorAll('[role="option"]') || []);
    if (!options.length) return;
    event.preventDefault();
    const index = options.indexOf(document.activeElement);
    const next = event.key === "Home" ? options[0]
      : event.key === "End" ? options[options.length - 1]
      : options[Math.min(options.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
    next?.focus();
  };

  return (
    <section className="dce dc-reveal" aria-labelledby="dc-episodes-title" data-testid="detail-episodes">
      <div className="dce__head">
        <div className="dce__heading">
          <h2 id="dc-episodes-title" className="dce__title">Episodi</h2>
          <p className="dce__subtitle">
            Stagione {selected}
            {seasonYear ? " · " + seasonYear : ""}
            {" · "}
            {availableCount} {availableCount === 1 ? "episodio disponibile" : "episodi disponibili"}
          </p>
        </div>
        {seasons.length > 1 ? (
          <div className="dce__picker" ref={pickerRef}>
            <button
              type="button"
              ref={pickerButtonRef}
              className="dce__picker-button"
              data-testid="detail-season-picker"
              aria-haspopup="listbox"
              aria-expanded={pickerOpen}
              aria-label={`Stagione ${selected}, ${availableCount} episodi disponibili. Cambia stagione`}
              onClick={() => setPickerOpen((value) => !value)}
            >
              <span className="dce__picker-label">Stagione {selected}</span>
              <span className="dce__picker-count">{availableCount} episodi</span>
              <ExpandMore aria-hidden="true" className={pickerOpen ? "is-up" : ""} />
            </button>
            {pickerOpen ? (
              <div className="dce__picker-panel" data-testid="detail-season-panel">
                <div className="dce__picker-head">
                  <span className="dce__picker-head-text">
                    <strong>Scegli stagione</strong>
                    <small>{seasons.length} {seasons.length === 1 ? "stagione disponibile" : "stagioni disponibili"}</small>
                  </span>
                  <button type="button" className="dce__picker-close" aria-label="Chiudi scelta stagione"
                    onClick={() => { setPickerOpen(false); pickerButtonRef.current?.focus({ preventScroll: true }); }}>
                    <Close aria-hidden="true" />
                  </button>
                </div>
                <div className="dce__picker-grid" role="listbox" aria-label="Scegli stagione" onKeyDown={onPickerKeyDown}>
                {seasons.map((season) => {
                  const n = Number(season.season_number);
                  const active = n === selected;
                  const count = availableEpisodes?.[n]?.length || 0;
                  const year = String(season.air_date || "").slice(0, 4);
                  return (
                    <button
                      key={n}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={"dce__season-option" + (active ? " is-active" : "")}
                      data-testid="detail-season-option"
                      aria-label={`Stagione ${n}, ${count} episodi disponibili${year ? ", " + year : ""}`}
                      onClick={() => { setSelected(n); setPickerOpen(false); pickerButtonRef.current?.focus({ preventScroll: true }); }}
                    >
                      <span className="dce__season-num">{n}</span>
                      <span className="dce__season-text">
                        <span className="dce__season-title">Stagione {n}</span>
                        <span className="dce__season-meta">
                          <span>{count} episodi</span>
                          {year ? <span className="dce__season-year">· {year}</span> : null}
                        </span>
                      </span>
                      {active ? <Check aria-hidden="true" className="dce__season-check" /> : null}
                    </button>
                  );
                })}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <span className="dce__single">{selectedSeason?.name || "Stagione " + selected}</span>
        )}
      </div>

      {query.isLoading ? (
        <div className="dce__list" aria-busy="true" aria-label="Caricamento episodi">
          {[0, 1, 2].map((i) => (
            <div key={i} className="dce__skeleton" aria-hidden="true">
              <span className="dce__skeleton-thumb" />
              <span className="dce__skeleton-lines"><i /><i /><i /></span>
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <div className="dce__empty">
          <p>Non siamo riusciti a caricare gli episodi.</p>
          <button type="button" className="dce__retry" onClick={() => query.refetch()}>Riprova</button>
        </div>
      ) : episodes.length ? (
        <ol className="dce__list" key={selected}>
          {episodes.map((episode, index) => {
            const number = Number(episode.episode_number);
            const stillKey = selected + "-" + number;
            const still = brokenStills.has(stillKey)
              ? null
              : episode.still_path
                ? STILL_BASE + "w780" + episode.still_path
                : fallbackStill;
            const stillSet = episode.still_path && still
              ? STILL_BASE + "w300" + episode.still_path + " 300w, " + STILL_BASE + "w780" + episode.still_path + " 780w"
              : undefined;
            const current = progressSeason === Number(selected) && progressEpisode === number && progressRatio > 0;
            const runtime = formatRuntime(episode.runtime);
            const airDate = formatAirDate(episode.air_date);
            const vote = Number(episode.vote_average || 0);
            const title = episode.name || "Episodio " + number;
            const earlyUntil = earlyEpisodes?.[selected + ":" + number] || null;
            const earlyActive = isEarlyAccessActive(earlyUntil);
            const earlyLocked = earlyActive && Boolean(earlyLockedFor?.(selected, number));
            return (
              <li key={episode.id || number} style={{ "--dce-i": Math.min(index, 10) }} className="dce__row">
                <button
                  type="button"
                  className={"dce__episode" + (current ? " is-current" : "") + (earlyLocked ? " is-early-locked" : "")}
                  aria-label={earlyLocked
                    ? `Episodio ${number} · ${title}: ${EARLY_LABEL_UNLIMITED.toLowerCase()} con Unlimited, per il tuo piano ${EARLY_LABEL_AFTER.toLowerCase()}, ${formatAvailableAt(earlyUntil)}. Passa a Unlimited per guardarlo ora`
                    : `Guarda stagione ${selected}, episodio ${number} · ${title}${current ? " · riprendi da dove eri rimasto" : ""}`}
                  onClick={() => onPlayEpisode(selected, number)}
                >
                  <span className="dce__num" aria-hidden="true">{number}</span>
                  <span className="dce__thumb">
                    {still ? (
                      <img
                        src={still}
                        srcSet={stillSet}
                        sizes="(max-width: 700px) 160px, 240px"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={() => setBrokenStills((prev) => new Set(prev).add(stillKey))}
                      />
                    ) : (
                      <span className="dce__thumb-fallback" aria-hidden="true">
                        <span className="dce__thumb-fallback-code">S{selected} · E{number}</span>
                        <span className="dce__thumb-fallback-num">{number}</span>
                      </span>
                    )}
                    <span className="dce__thumb-shade" aria-hidden="true" />
                    <span className="dce__play" aria-hidden="true">{earlyLocked ? <LockRoundedIcon /> : <Play />}</span>
                    <span className="dce__thumb-num" aria-hidden="true">E{number}</span>
                    {quality ? <span className="dce__quality" aria-hidden="true">{quality}</span> : null}
                    {current ? (
                      <span className="dce__bar" aria-hidden="true">
                        <i style={{ width: Math.max(4, progressRatio * 100) + "%" }} />
                      </span>
                    ) : null}
                  </span>
                  <span className="dce__text">
                    <span className="dce__top">
                      <span className="dce__episode-title">{title}</span>
                      {earlyActive ? (
                        <span className="dce__chip dce__chip--early" data-testid="episode-early-badge">
                          <LockRoundedIcon aria-hidden="true" />
                          {EARLY_LABEL_UNLIMITED}
                        </span>
                      ) : null}
                      {current ? (
                        <span className="dce__chip dce__chip--current">
                          <Check aria-hidden="true" />
                          {remainingMinutes ? `Riprendi · ${remainingMinutes} min rimasti` : "In corso"}
                        </span>
                      ) : null}
                    </span>
                    <span className="dce__meta">
                      <span>Episodio {number}</span>
                      {runtime ? <span>{runtime}</span> : null}
                      {airDate ? <span>{airDate}</span> : null}
                      {vote > 0 ? <span className="dce__vote">★ {vote.toFixed(1).replace(".", ",")}</span> : null}
                    </span>
                    {episode.overview ? <span className="dce__desc">{episode.overview}</span> : null}
                    <span className="dce__cta" aria-hidden="true">
                      {earlyLocked
                        ? <><LockRoundedIcon />Guarda ora con Unlimited · per te {formatAvailableAt(earlyUntil)}</>
                        : <><Play />{current ? "Riprendi episodio" : "Guarda episodio"}</>}
                    </span>
                  </span>
                </button>
                <DownloadButton
                  mediaType="tv"
                  tmdbId={mediaId}
                  season={selected}
                  episode={number}
                  title={`${seriesTitle || ""} S${selected}E${number} ${title}`.trim()}
                  earlyUntil={earlyUntil}
                  variant="episode"
                />
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="dce__empty">Nessun episodio disponibile per questa stagione.</div>
      )}
    </section>
  );
}
