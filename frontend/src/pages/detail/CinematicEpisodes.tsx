// @ts-nocheck
/** Episodi della serie (TMDB, in italiano): selettore stagione + elenco episodi. */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINT_URL } from "src/constant";

import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ExpandMore from "@mui/icons-material/ExpandMoreRounded";
import Play from "@mui/icons-material/PlayArrowRounded";

const STILL_BASE = "https://image.tmdb.org/t/p/";

export default function CinematicEpisodes({ mediaId, detail, progressItem, initialSeason, availableEpisodes, fallbackStill, onPlayEpisode }) {
  const seasons = useMemo(
    () => (detail?.seasons || []).filter((season) => Number(season?.season_number) > 0 && Number(season?.episode_count || 0) > 0 && !!availableEpisodes?.[season.season_number]?.length),
    [detail?.seasons, availableEpisodes]
  );
  const firstSeason = Number(seasons[0]?.season_number || 1);
  const wanted = seasons.some((season) => Number(season.season_number) === Number(initialSeason))
    ? Number(initialSeason)
    : firstSeason;
  const [anchor, setAnchor] = useState(null);
  const [selected, setSelected] = useState(wanted);
  useEffect(() => setSelected(wanted), [mediaId, wanted]);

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
          <>
            <button type="button" className="lh-island season-glass" data-testid="detail-season-select"
              aria-haspopup="menu" aria-expanded={!!anchor} aria-controls={anchor ? "season-menu" : undefined}
              onClick={event => setAnchor(event.currentTarget)}>
              <span className="lh-nav__link">Stagione {selected}<ExpandMore /></span>
            </button>
            <Menu id="season-menu" anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
              anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
              transformOrigin={{ vertical: "top", horizontal: "right" }}
              PaperProps={{className:"lh-pop lh-navpop season-options"}}
              MenuListProps={{"aria-label":"Scegli stagione"}}>
              {seasons.map(({season_number:n,name}) => (
                <MenuItem key={n} selected={Number(n) === selected}
                  className={"lh-navpop__item lh-mi" + (Number(n) === selected ? " is-active" : "")}
                  onClick={() => {setSelected(Number(n)); setAnchor(null);}}>
                  {name || "Stagione " + n}
                </MenuItem>
              ))}
            </Menu>
          </>

        ) : (
          <span className="dc-section__count">{seasons[0].name || "Stagione 1"}</span>
        )}
      </div>

      {query.isLoading ? (
        <div className="dc-episodes__empty">Caricamento episodi…</div>
      ) : query.isError ? (
        <button className="dc-glass dc-pill" onClick={() => query.refetch()}>Riprova a caricare gli episodi</button>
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
                <button type="button" className={"dc-episode" + (current ? " is-current" : "")}
                  aria-label={`Guarda stagione ${selected}, episodio ${number} · ${episode.name || ""}`}
                  onClick={() => onPlayEpisode(selected, number)}>
                  <span className="dc-episode__num" aria-hidden="true">{number}</span>
                  <span className="dc-episode__thumb">
                    {still ? <img src={still} srcSet={stillSet} sizes="(max-width: 700px) 132px, 208px" alt="" loading="lazy" decoding="async" /> : null}
                    <span className="dc-episode__play" aria-hidden="true"><Play /></span>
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
