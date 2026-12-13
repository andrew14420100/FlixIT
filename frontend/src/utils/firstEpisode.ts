/**
 * Primo episodio disponibile di una serie dal catalogo HLS
 * (mappa stagione -> episodi). Le serie possono partire da una stagione
 * successiva alla prima: non assumere mai S1E1.
 */
export type EpisodeMap = Record<string, number[]> | null | undefined;

export function firstAvailableEpisode(
  episodes: EpisodeMap,
): { season: number; episode: number } | null {
  if (!episodes) return null;
  const seasons = Object.keys(episodes)
    .map(Number)
    .filter((season) => Number.isInteger(season) && season > 0 && episodes[String(season)]?.length)
    .sort((a, b) => a - b);
  for (const season of seasons) {
    const available = [...episodes[String(season)]]
      .map(Number)
      .filter((episode) => Number.isInteger(episode) && episode > 0)
      .sort((a, b) => a - b);
    if (available.length) return { season, episode: available[0] };
  }
  return null;
}

export function hasEpisode(episodes: EpisodeMap, season: unknown, episode: unknown): boolean {
  const s = Number(season);
  const e = Number(episode);
  if (!episodes || !Number.isInteger(s) || !Number.isInteger(e)) return false;
  return !!episodes[String(s)]?.includes(e);
}
