/**
 * Qualità adattiva dei trailer: la regola (funzione pura, provata nei test) che sceglie il «tetto»
 * di qualità. Sotto il tetto hls.js sceglie il livello in base alla banda misurata; i cambi avvengono
 * tra un frammento e l'altro, quindi la riproduzione non si interrompe.
 *
 * Il tetto tiene conto di: pixel effettivamente mostrati (riquadro, copertura, zoom, densità),
 * modalità (sfondo, avvio manuale, schermo intero), preferenza dell'utente, risparmio dati,
 * prestazioni del dispositivo, banda e sua stabilità, buffer disponibile, fotogrammi persi e
 * visibilità. Sale solo con margine (buffer pieno, nessuna perdita dovuta alla risoluzione, video visibile),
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
  /**
   * La riproduzione va avanti da qualche secondo senza ricerche: prima, un buffer corto è normale
   * (avvio, cambio di livello, ripresa) e non deve far scendere la qualità.
   */
  settled?: boolean;
  /** Il browser dichiara una connessione cellulare (navigator.connection.type). */
  cellular?: boolean;
  /** Fotogrammi persi misurati finora per livello (media mobile): dicono se abbassare la risoluzione aiuta. */
  dropsByLevel?: Record<number, number>;
}

/**
 * I fotogrammi persi dipendono dalla risoluzione solo se al livello inferiore se ne perdono
 * sensibilmente meno. Se il livello sotto è già stato provato con perdite simili, la causa è altrove
 * (animazioni della pagina, scheda in secondo piano, macchina occupata) e scendere toglie solo nitidezza.
 */
export function dropsTiedToResolution(drops: Record<number, number> | undefined, playing: number, ratio: number): boolean {
  if (playing <= 0) return false;
  // A un livello più alto, già provato, se ne perdevano quasi altrettanti: scendere non ha aiutato.
  for (const [level, measured] of Object.entries(drops || {})) {
    if (Number(level) > playing && ratio > measured * 0.6) return false;
  }
  const lower = drops?.[playing - 1];
  return lower == null || lower < ratio * 0.6;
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

/**
 * Livello più piccolo i cui pixel coprono quelli fisici mostrati. A pari risoluzione le fonti offrono
 * più varianti (per Dune 1920×800 a 4,0, 5,2 e 6,9 Mbit/s medi): il più ricco per l'avvio manuale e lo
 * schermo intero; per le anteprime di sfondo (`lean`) il più leggero, stessa risoluzione a metà dei dati.
 */
export function displayNeed(c: Pick<Conditions, "levels" | "box" | "dpr" | "zoom" | "cover">, dprCap: number, lean = false): number {
  const dpr = Math.min(Math.max(c.dpr || 1, 1), dprCap);
  let cap = -1;
  c.levels.forEach((level, index) => {
    const lw = level.width || 0, lh = level.height || 1;
    const aspect = lw / lh;
    const shown = (c.cover ? Math.max(c.box.width, c.box.height * aspect) : Math.min(c.box.width, c.box.height * aspect)) * (c.zoom || 1);
    if (lw < shown * dpr) return;
    if (cap < 0) { cap = index; return; }
    const cw = c.levels[cap].width || 0;
    const richer = (level.bitrate || 0) >= (c.levels[cap].bitrate || 0);
    if (lw < cw || (lw === cw && (lean ? !richer : richer))) cap = index;
  });
  if (cap < 0) {
    const best = top(c.levels);
    if (!lean) return best;
    // Nessun livello basta: la risoluzione più alta, nella variante più leggera.
    const width = c.levels[best].width || 0;
    let leanest = best;
    c.levels.forEach((l, i) => { if ((l.width || 0) === width && (l.bitrate || 0) < (c.levels[leanest].bitrate || 0)) leanest = i; });
    return leanest;
  }
  return cap;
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
    ceiling = c.pref === "max" && background && !saver ? top(c.levels) : displayNeed(c, dprCap, background && c.pref !== "max");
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
  // Rete cellulare dichiarata dal browser (Chrome su Android): le anteprime di sfondo restano entro
  // la classe 720p larga (1500 px), come in produzione; avvio manuale e schermo intero non cambiano.
  if (background && c.cellular && c.pref === "auto") {
    const limited = Math.min(ceiling, highestAtMost(c.levels, 1500));
    if (limited < ceiling) { ceiling = limited; reasons.push("rete cellulare"); }
  }

  // 3. Rete: con la preferenza automatica il tetto non supera ciò che la banda stabile regge.
  const safe = safeBandwidth(c.bandwidth, c.samples);
  if (safe && c.pref !== "max") {
    const net = sustainable(c.levels, safe);
    if (net < ceiling) { ceiling = net; reasons.push("rete"); }
  }

  // 4. Emergenze, rispetto al livello in riproduzione: buffer quasi vuoto o fotogrammi persi.
  if (c.playing >= 0) {
    if (c.settled !== false && c.bufferAhead < 2 && c.playing > 0 && ceiling >= c.playing) {
      ceiling = c.playing - 1; reasons.push("buffer basso");
    }
    if (c.framesInWindow >= 30 && c.droppedRatio > 0.08 && c.playing > 0 && ceiling >= c.playing) {
      if (dropsTiedToResolution(c.dropsByLevel, c.playing, c.droppedRatio)) {
        ceiling = Math.min(ceiling, c.playing - 1); reasons.push("fotogrammi persi");
      } else {
        reasons.push("fotogrammi persi non dovuti alla risoluzione");
      }
    }
  }

  // 5. Salita prudente: un gradino alla volta, solo con buffer pieno, nessuna perdita e video visibile.
  if (!c.jump && c.ceiling >= 0 && ceiling > c.ceiling) {
    // Le perdite contano solo se dipendono dalla risoluzione e se il gradino sopra, già provato,
    // non ne ha mostrate di più.
    const above = c.dropsByLevel?.[c.ceiling + 1];
    const dropsOk = (c.droppedRatio < 0.03 || (c.playing >= 0 && !dropsTiedToResolution(c.dropsByLevel, c.playing, c.droppedRatio)))
      && (above == null || above <= c.droppedRatio * 1.4 + 0.02);
    const healthy = c.bufferAhead >= 6 && dropsOk && c.visibleRatio >= 0.5;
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
