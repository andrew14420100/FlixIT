// @ts-nocheck
/** Logica pura del flusso episodi: prossimo disponibile e salti intro/recap. */

export function nextAvailableEpisode(episodes, season, episode) {
  const all = [];
  for (const [rawSeason, list] of Object.entries(episodes || {})) {
    const s = Number(rawSeason);
    if (!Number.isInteger(s) || s <= 0 || !Array.isArray(list)) continue;
    for (const rawEpisode of list) {
      const e = Number(rawEpisode);
      if (Number.isInteger(e) && e > 0) all.push({ season: s, episode: e });
    }
  }
  all.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return all.find((item) => item.season > season
    || (item.season === season && item.episode > episode)) || null;
}

function validRange(range) {
  const start = Number(range?.start);
  const end = Number(range?.end);
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
    ? { start, end } : null;
}

/** Salto attivo al secondo t: il recap (inizio episodio) ha precedenza. */
export function activeSkip(markers, t) {
  const time = Number(t);
  if (!Number.isFinite(time) || time < 0) return null;
  for (const kind of ["recap", "intro"]) {
    const range = validRange(markers?.[kind]);
    if (range && time >= range.start && time < range.end - 0.4) {
      return { kind, ...range, label: kind === "recap" ? "Salta" : "Salta intro" };
    }
  }
  return null;
}
