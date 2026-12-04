/**
 * Qualità adattiva dei trailer: la regola (funzione pura, provata nei test) che sceglie il «tetto»
 * di qualità. Sotto il tetto hls.js sceglie il livello in base alla banda misurata; i cambi avvengono
 * tra un frammento e l'altro, quindi la riproduzione non si interrompe.
 *
 * Il tetto tiene conto di: pixel effettivamente mostrati (riquadro, copertura, zoom, densità),
 * modalità (sfondo, avvio manuale, schermo intero), preferenza dell'utente, risparmio dati,
 * prestazioni del dispositivo, banda e sua stabilità, buffer disponibile, fotogrammi persi e
 * visibilità. Sale solo con margine (buffer pieno, nessun fotogramma perso, video ben visibile),
 * un gradino alla volta; scende subito quando serve.
 */
import type { QualityPref } from "./qualityPreference";

export type Mode = "background" | "manual" | "fullscreen";
export type Tier = "low" | "mid" | "high";
export interface Level { width: number; height: number; bitrate: number }

export interface Conditions {
  levels: Level[];
  box: { width: number; height: number };
  dpr: number;
  zoom: number;
  cover: boolean;
  bandwidth: number | null;
  samples: number[];
  bufferAhead: number;
  droppedRatio: number;
  framesInWindow: number;
  tier: Tier;
  saveData: boolean;
  visibleRatio: number;
  pref: QualityPref;
  mode: Mode;
  playing: number;
  ceiling: number;
  /** Cambio di contesto (avvio, schermo intero, preferenza, dimensioni): il tetto può salire di colpo. */
  jump: boolean;
}

export interface Decision { ceiling: number; start: number; reasons: string[] }

const SAVER_BACKGROUND_WIDTH = 854;
const SAVER_MANUAL_WIDTH = 1280;
const FULL_HD_WIDTH = 1920;

function highestAtMost(levels: Level[], maxWidth: number): number {
  let best = -1;
  levels.forEach((l, i) => { if ((l.width || 0) <= maxWidth && (best < 0 || i > best)) best = i; });
  return best < 0 ? 0 : best;
}

function top(levels: Level[]): number {
  let best = 0;
  levels.forEach((l, i) => {
    const b = levels[best];
    if ((l.width || 0) > (b.width || 0) || ((l.width || 0) === (b.width || 0) && (l.bitrate || 0) >= (b.bitrate || 0))) best = i;
  });
  return best;
}

/** Livello più piccolo i cui pixel coprono quelli fisici mostrati (a pari larghezza, il più ricco). */
export function displayNeed(c: Pick<Conditions, "levels" | "box" | "dpr" | "zoom" | "cover">, dprCap: number): number {
  const dpr = Math.min(Math.max(c.dpr || 1, 1), dprCap);
  let cap = -1;
  c.levels.forEach((level, index) => {
    const lw = level.width || 0, lh = level.height || 1;
    const aspect = lw / lh;
    const shown = (c.cover ? Math.max(c.box.width, c.box.height * aspect) : Math.min(c.box.width, c.box.height * aspect)) * (c.zoom || 1);
    if (lw >= shown * dpr && (cap < 0 || lw <= (c.levels[cap].width || 0))) cap = index;
  });
  return cap < 0 ? top(c.levels) : cap;
}

/** Banda su cui contare: la stima, ridotta quanto più i frammenti recenti sono stati irregolari. */
export function safeBandwidth(estimate: number | null, samples: number[]): number | null {
  const s = samples.filter((x) => x > 0).slice(-8);
  if (s.length >= 3) {
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
    const cv = mean ? sd / mean : 1;
    const steady = mean * (1 - Math.min(cv, 0.5));
    return estimate ? Math.min(estimate, steady) : steady;
  }
  return estimate || null;
}

function sustainable(levels: Level[], bandwidth: number): number {
  let best = 0;
  levels.forEach((l, i) => { if ((l.bitrate || 0) <= bandwidth * 0.8 && i > best) best = i; });
  return best;
}

export function decideCeiling(c: Conditions): Decision {
  const reasons: string[] = [];
  const n = c.levels.length;
  if (!n) return { ceiling: -1, start: -1, reasons: ["nessun livello"] };
  const saver = c.pref === "saver" || c.saveData;
  const background = c.mode === "background";

  // 1. Pixel mostrati e preferenza.
  let ceiling: number;
  if (c.pref === "max" && !saver && !background) {
    ceiling = top(c.levels);
    reasons.push("massima qualità");
  } else {
    const dprCap = saver ? 1 : c.pref === "max" ? 3 : c.tier === "low" ? 1.5 : 2;
    ceiling = c.pref === "max" && background && !saver ? top(c.levels) : displayNeed(c, dprCap);
    reasons.push(c.mode === "fullscreen" ? "schermo intero" : "pixel mostrati");
  }
  if (saver) {
    ceiling = Math.min(ceiling, highestAtMost(c.levels, background ? SAVER_BACKGROUND_WIDTH : SAVER_MANUAL_WIDTH));
    reasons.push("risparmio dati");
  }

  // 2. Dispositivo: il 4K di sfondo solo su dispositivi potenti con un riquadro davvero grande
  // (almeno 2560 pixel fisici di larghezza): su un telefono è decodifica e batteria senza beneficio.
  const bigPanel = c.box.width * Math.max(c.dpr || 1, 1) >= 2560;
  if (background && (c.tier !== "high" || !bigPanel) && c.pref !== "max") {
    const limited = Math.min(ceiling, highestAtMost(c.levels, FULL_HD_WIDTH));
    if (limited < ceiling) { ceiling = limited; reasons.push("dispositivo"); }
  }

  // 3. Rete: con la preferenza automatica il tetto non supera ciò che la banda stabile regge.
  const safe = safeBandwidth(c.bandwidth, c.samples);
  if (safe && c.pref !== "max") {
    const net = sustainable(c.levels, safe);
    if (net < ceiling) { ceiling = net; reasons.push("rete"); }
  }

  // 4. Emergenze, rispetto al livello in riproduzione: buffer quasi vuoto o fotogrammi persi.
  if (c.playing >= 0) {
    if (c.bufferAhead < 2 && c.playing > 0 && ceiling >= c.playing) {
      ceiling = c.playing - 1; reasons.push("buffer basso");
    }
    if (c.framesInWindow >= 30 && c.droppedRatio > 0.08 && c.playing > 0 && ceiling >= c.playing) {
      ceiling = Math.min(ceiling, c.playing - 1); reasons.push("fotogrammi persi");
    }
  }

  // 5. Salita prudente: un gradino alla volta, solo con buffer pieno, nessuna perdita e video visibile.
  if (!c.jump && c.ceiling >= 0 && ceiling > c.ceiling) {
    const healthy = c.bufferAhead >= 6 && c.droppedRatio < 0.03 && c.visibleRatio >= 0.5;
    ceiling = healthy ? c.ceiling + 1 : c.ceiling;
    reasons.push(healthy ? "sale di un gradino" : "attende condizioni migliori");
  }

  ceiling = Math.max(0, Math.min(n - 1, ceiling));
  // Avvio: direttamente al livello che la banda ricordata regge (niente primi secondi sfocati).
  const start = safe ? Math.min(ceiling, sustainable(c.levels, safe)) : ceiling;
  return { ceiling, start, reasons };
}

/** Prestazioni del dispositivo stimate prima di riprodurre; i fotogrammi persi le correggono dopo. */
export function deviceTier(cores?: number, memory?: number): Tier {
  const c = Number(cores || 0), m = Number(memory || 0);
  if ((c && c <= 4) || (m && m <= 2)) return "low";
  if (c >= 8 && (!m || m >= 8)) return "high";
  return "mid";
}
