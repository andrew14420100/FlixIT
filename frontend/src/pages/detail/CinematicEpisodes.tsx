// @ts-nocheck
/** Episodi della serie (TMDB, in italiano): selettore stagione + elenco episodi. */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINT_URL, TMDB_V3_API_KEY } from "src/constant";

const STILL_BASE = "https://image.tmdb.org/t/p/";

function aired(dateText) {
  if (!dateText) return false;
  const time = Date.parse(dateText);
  return Number.isFinite(time) && time <= Date.now();
}

const PlayIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>
);

export default function CinematicEpisodes({ mediaId, detail, progressItem, initialSeason, fallbackStill, onPlayEpisode }) {
  const seasons = useMemo(
    () => (detail?.seasons || []).filter((season) => Number(season?.season_number) > 0 && Number(season?.episode_count || 0) > 0),
    [detail?.seasons]
  );
  const firstSeason = Number(seasons[0]?.season_number || 1);
  const wanted = seasons.some((season) => Number(season.season_number) === Number(initialSeason))
    ? Number(initialSeason)
    : firstSeason;
  const [selected, setSelected] = useState(wanted);
  useEffect(() => setSelected(wanted), [mediaId, wanted]);

  const query = useQuery({
    queryKey: ["dc-tv-season-v1", mediaId, selected],
    queryFn: async ({ signal }) => {
      const url = API_ENDPOINT_URL + "/tv/" + mediaId + "/season/" + selected + "?api_key=" + TMDB_V3_API_KEY + "&language=it-IT";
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
    () => (query.data?.episodes || []).filter((episode) => aired(episode?.air_date)),
    [query.data]
  );

  if (!seasons.length) return null;

  const progressSeason = Number(progressItem?.season || 0);
  const progressEpisode = Number(progressItem?.episode || 0);
  const progressRatio = Number(progressItem?.duration || 0) > 0
    ? Math.min(1, Number(progressItem?.progress || 0) / Number(progressItem.duration))
    : 0;

  return (
    <section className="dc-section dc-reveal" aria-labelledby="dc-episodes-title" data-testid="detail-episodes">
      <div className="dc-section__head">
        <h2 id="dc-episodes-title" className="dc-h2">Episodi</h2>
        {seasons.length > 1 ? (
          <label className="dc-season">
            <span className="dc-visually-hidden">Stagione</span>
            <select
              className="dc-glass dc-season__select"
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
              data-testid="detail-season-select"
            >
              {seasons.map((season) => (
                <option key={season.season_number} value={season.season_number}>
                  {season.name || "Stagione " + season.season_number}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="dc-section__count">{seasons[0].name || "Stagione 1"}</span>
        )}
      </div>

      {query.isLoading ? (
        <div className="dc-episodes__empty">Caricamento episodi…</div>
      ) : episodes.length ? (
        <ol className="dc-episodes">
          {episodes.map((episode) => {
            const number = Number(episode.episode_number);
            const still = episode.still_path ? STILL_BASE + "w780" + episode.still_path : fallbackStill;
            const stillSet = episode.still_path
              ? STILL_BASE + "w300" + episode.still_path + " 300w, " + STILL_BASE + "w780" + episode.still_path + " 780w, " + STILL_BASE + "original" + episode.still_path + " 1920w"
              : undefined;
            const current = progressSeason === Number(selected) && progressEpisode === number && progressRatio > 0;
            const runtime = Number(episode.runtime || 0);
            return (
              <li key={episode.id || number}>
                <button
                  type="button"
                  className={"dc-episode" + (current ? " is-current" : "")}
                  onClick={() => onPlayEpisode(Number(selected), number)}
                  aria-label={"Riproduci episodio " + number + (episode.name ? ": " + episode.name : "")}
                >
                  <span className="dc-episode__num" aria-hidden="true">{number}</span>
                  <span className="dc-episode__thumb">
                    {still ? <img src={still} srcSet={stillSet} sizes="(max-width: 700px) 132px, 208px" alt="" loading="lazy" decoding="async" /> : null}
                    <span className="dc-episode__play" aria-hidden="true"><PlayIcon /></span>
                    {current ? <span className="dc-episode__bar" style={{ width: Math.max(4, progressRatio * 100) + "%" }} /> : null}
                  </span>
                  <span className="dc-episode__text">
                    <span className="dc-episode__top">
                      <span className="dc-episode__title">{episode.name || "Episodio " + number}</span>
                      {runtime ? <span className="dc-episode__runtime">{runtime} min</span> : null}
                    </span>
                    {episode.overview ? <span className="dc-episode__desc">{episode.overview}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="dc-episodes__empty">Nessun episodio disponibile per questa stagione.</div>
      )}
    </section>
  );
}
