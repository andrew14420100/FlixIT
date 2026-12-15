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

/**
 * Inizio dei titoli di coda (secondo da cui proporre il prossimo episodio).
 *
 * 1. Se il backend fornisce `credits_start` (rilevato automaticamente o
 *    corretto a mano in Studio) si usa quello, purché plausibile: positivo,
 *    prima della fine e con una coda non più lunga di ~6 minuti (o il 30%
 *    della durata, minimo 2 minuti): un valore assurdo — es. a metà
 *    episodio — viene scartato invece di interrompere la visione.
 * 2. Senza marker si stima con prudenza, solo per episodi da almeno
 *    10 minuti: coda del 2% della durata, limitata tra 35 e 70 secondi
 *    (20 min -> 35s, 40 min -> 48s, 60+ min -> 70s). È una stima: può
 *    partire un po' prima o dopo i veri crediti, per questo il countdown
 *    resta annullabile. Sotto i 10 minuti niente stima: resta solo il
 *    countdown a fine file.
 */
export function creditsStart(markers, duration) {
  const total = Number(duration);
  const hasDuration = Number.isFinite(total) && total > 0;
  const explicit = Number(markers?.credits_start);
  if (Number.isFinite(explicit) && explicit > 0) {
    if (!hasDuration) return explicit;
    const maxTail = Math.min(360, Math.max(120, total * 0.3));
    if (explicit < total && total - explicit <= maxTail) return explicit;
  }
  if (!hasDuration || total < 600) return null;
  const tail = Math.min(70, Math.max(35, total * 0.02));
  return total - tail;
}

/**
 * Vero quando far partire il countdown del prossimo episodio ai crediti.
 * Richiede riproduzione in corso: da fermo (pausa, resume o seek oltre i
 * crediti) non parte niente; appena si è in play ai crediti — attraversati
 * guardando, ripresi da lì, raggiunti con un seek o marker arrivati in
 * ritardo dal rilevamento automatico — parte una sola volta. A file finito
 * (currentTime >= duration) decide il fallback "ended" del player.
 */
export function shouldStartNextCountdown({
  markers, duration, currentTime, playing, hasNext, alreadyStarted, cancelled,
} = {}) {
  if (!hasNext || !playing || alreadyStarted || cancelled) return false;
  const time = Number(currentTime);
  if (!Number.isFinite(time) || time < 0) return false;
  const total = Number(duration);
  if (Number.isFinite(total) && total > 0 && time >= total) return false;
  const start = creditsStart(markers, duration);
  return start !== null && time >= start;
}

/**
 * Marker completi per smettere di ricontrollare il backend: intro e crediti
 * presenti. Il recap non è richiesto (molti episodi non ce l'hanno).
 */
export function markersComplete(markers) {
  const credits = Number(markers?.credits_start);
  return !!validRange(markers?.intro) && Number.isFinite(credits) && credits > 0;
}
