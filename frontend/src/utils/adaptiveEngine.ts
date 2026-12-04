/**
 * Collega la regola di utils/adaptiveQuality.ts a un'istanza di hls.js e al suo <video>.
 * Ogni 2 secondi (e subito a ogni cambio di contesto) raccoglie banda, stabilità, buffer, fotogrammi
 * persi, dimensioni e visibilità, e aggiorna `autoLevelCapping`: hls.js passa al nuovo livello dal
 * frammento successivo, senza svuotare il buffer né fermare il video.
 */
import type Hls from "hls.js";
import { decideCeiling, deviceTier, dropsTiedToResolution, type Level, type Mode, type Tier } from "./adaptiveQuality";
import { getQualityPref, QUALITY_EVENT } from "./qualityPreference";
import { saveDataMode } from "./videoBudget";

const BW_KEY = "dg:bw";
const TIER_KEY = "dg:tier-demoted";

/** Banda misurata nelle visite precedenti: hls.js parte da qui invece che da un valore fisso. */
export function rememberedBandwidth(fallback = 5_000_000): number {
  try {
    const value = Number(localStorage.getItem(BW_KEY) || 0);
    if (value > 100_000) return value;
  } catch { /* */ }
  const conn = (navigator as any)?.connection;
  if (conn?.downlink) return Math.max(500_000, conn.downlink * 1_000_000 * 0.8);
  return fallback;
}

function currentTier(): Tier {
  try { if (sessionStorage.getItem(TIER_KEY)) return "low"; } catch { /* */ }
  const nav = navigator as any;
  return deviceTier(nav?.hardwareConcurrency, nav?.deviceMemory);
}

export interface EngineOptions {
  box: () => HTMLElement | null;
  mode: Mode;
  zoom?: number;
  cover?: boolean;
  visibleRatio?: () => number;
}

export interface Engine {
  /** Livello scelto a mano (-1 = automatico): finché è a mano il motore non interviene. */
  setManual(index: number): void;
  detach(): void;
}

export function attachAdaptiveQuality(hls: Hls, video: HTMLVideoElement, HlsClass: typeof Hls, opts: EngineOptions): Engine {
  const samples: number[] = [];
  let ceiling = -1;
  let manual = -1;
  let lastDropped = 0, lastTotal = 0;
  let badTicks = 0;
  // Fotogrammi persi per livello, con l'ora della misura: valgono 60 s, poi si riprova.
  const dropStats: Record<number, { ratio: number; at: number }> = {};
  const freshDrops = () => {
    const out: Record<number, number> = {};
    const now = Date.now();
    for (const [k, v] of Object.entries(dropStats)) if (now - v.at < 60_000) out[Number(k)] = v.ratio;
    return out;
  };
  let lastUpgrade = 0;
  // Da dove è partita (o ripartita dopo pausa o ricerca) la riproduzione: il buffer si giudica dopo 5 s
  // di video; un blocco a metà riproduzione invece conta subito.
  let steadyFrom: number | null = null;
  let mode: Mode = opts.mode;
  let pendingJump = true;
  let destroyed = false;

  const levels = (): Level[] => (hls.levels || []).map((l: any) => ({ width: l.width || 0, height: l.height || 0, bitrate: l.bitrate || l.averageBitrate || 0 }));

  const fullscreenEl = () => (document as any).fullscreenElement || (document as any).webkitFullscreenElement || null;
  const inFullscreen = () => { const el = fullscreenEl(); return !!el && (el === video || el.contains(video)); };

  const decide = (jump: boolean) => {
    if (destroyed || manual >= 0) return;
    const list = levels();
    if (!list.length) return;
    const box = opts.box();
    const fs = inFullscreen();
    mode = fs ? "fullscreen" : opts.mode;
    const rect = fs ? { width: window.screen?.width || window.innerWidth, height: window.screen?.height || window.innerHeight }
      : { width: box?.clientWidth || video.clientWidth || 0, height: box?.clientHeight || video.clientHeight || 0 };
    let bufferAhead = 0;
    try {
      const t = video.currentTime;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= t + 0.2 && video.buffered.end(i) > t) bufferAhead = video.buffered.end(i) - t;
      }
    } catch { /* */ }
    let droppedRatio = 0, framesInWindow = 0;
    const q = (video as any).getVideoPlaybackQuality?.();
    if (q) {
      const dropped = q.droppedVideoFrames - lastDropped, total = q.totalVideoFrames - lastTotal;
      lastDropped = q.droppedVideoFrames; lastTotal = q.totalVideoFrames;
      framesInWindow = Math.max(0, total);
      droppedRatio = total > 0 ? Math.max(0, dropped) / total : 0;
    }
    if (video.paused || video.seeking) steadyFrom = null;
    else if (steadyFrom == null) steadyFrom = video.currentTime;
    const settled = steadyFrom != null && video.currentTime - steadyFrom >= 5;
    const playingLevel = hls.currentLevel;
    // Perdite a lungo e legate alla risoluzione: il dispositivo è meno potente del previsto.
    const dropsByLevel = freshDrops();
    const tied = dropsTiedToResolution(dropsByLevel, playingLevel, droppedRatio);
    badTicks = framesInWindow >= 30 && droppedRatio > 0.15 && tied ? badTicks + 1 : 0;
    // Si misura solo a riproduzione avviata: i primi fotogrammi dopo un avvio si perdono comunque.
    if (settled && framesInWindow >= 30 && playingLevel >= 0) {
      const prev = dropsByLevel[playingLevel];
      dropStats[playingLevel] = { ratio: prev == null ? droppedRatio : prev * 0.7 + droppedRatio * 0.3, at: Date.now() };
    }
    if (badTicks >= 3) { try { sessionStorage.setItem(TIER_KEY, "1"); } catch { /* */ } }
    const estimate = (hls as any).bandwidthEstimate || null;
    const decision = decideCeiling({
      levels: list, box: rect, dpr: window.devicePixelRatio || 1, zoom: fs ? 1 : (opts.zoom || 1),
      cover: fs ? false : opts.cover !== false,
      bandwidth: estimate && isFinite(estimate) ? estimate : null, samples,
      bufferAhead, droppedRatio, framesInWindow, tier: currentTier(), saveData: saveDataMode(),
      visibleRatio: opts.visibleRatio ? opts.visibleRatio() : 1,
      pref: getQualityPref(), mode, playing: playingLevel, ceiling, jump: jump || pendingJump, dropsByLevel, settled,
      cellular: (navigator as any).connection?.type === "cellular",
    });
    pendingJump = false;
    if (decision.ceiling !== ceiling) {
      const rose = decision.ceiling > ceiling && ceiling >= 0;
      ceiling = decision.ceiling;
      hls.autoLevelCapping = ceiling;
      // Il tetto è salito ma nel buffer ci sono molti secondi a qualità più bassa: senza intervento la
      // nuova qualità si vedrebbe solo dopo. nextLevel = -1 lascia la scelta automatica e riscarica dal
      // frammento successivo, senza fermare il video. Al massimo una volta ogni 15 s.
      if (rose && (jump || ceiling - playingLevel >= 2)) upgradeBufferedQuality(playingLevel, bufferAhead, 8);
    } else {
      upgradeBufferedQuality(playingLevel, bufferAhead, 12);
    }
    if (estimate && isFinite(estimate) && estimate > 100_000) {
      try { localStorage.setItem(BW_KEY, String(Math.round(estimate))); } catch { /* */ }
    }
    const l = list[ceiling];
    video.dataset.aq = JSON.stringify({
      mode, pref: getQualityPref(), ceiling: l ? `${l.width}x${l.height}` : null,
      top: list.length ? `${list[list.length - 1].width}x${list[list.length - 1].height}` : null,
      playing: list[hls.currentLevel] ? `${list[hls.currentLevel].width}x${list[hls.currentLevel].height}` : null,
      loading: list[hls.loadLevel] ? `${list[hls.loadLevel].width}x${list[hls.loadLevel].height}` : null,
      buffer: Number(bufferAhead.toFixed(1)), dropped: Number(droppedRatio.toFixed(3)), bw: estimate ? Math.round(estimate) : null,
      reasons: decision.reasons,
    });
    return decision;
  };

  // Il buffer è pieno di frammenti a qualità più bassa di quella che ora la scelta automatica prenderebbe:
  // nextLevel = -1 resta in automatico e riscarica dal frammento successivo, senza fermare il video.
  // Non si interviene se i frammenti in arrivo sono già migliori, e al massimo una volta ogni 15 s.
  function upgradeBufferedQuality(playingLevel: number, bufferAhead: number, minBuffer: number) {
    if (manual >= 0 || playingLevel < 0 || bufferAhead <= minBuffer || Date.now() - lastUpgrade < 15_000) return;
    const wanted = Math.min((hls as any).nextAutoLevel ?? -1, ceiling);
    const queued = (hls as any).nextLevel ?? -1;
    if (wanted < playingLevel + 2 || queued >= wanted - 1) return;
    lastUpgrade = Date.now();
    hls.nextLevel = -1;
  }

  const onManifest = () => {
    const d = decide(true);
    if (d && d.start >= 0 && !(hls as any).__dgStarted) hls.startLevel = d.start;
  };
  const onFrag = (_e: any, data: any) => {
    const stats = data?.frag?.stats || data?.stats;
    if (!stats || data?.frag?.type !== "main") return;
    const bytes = stats.loaded || stats.total || 0;
    const start = stats.loading?.first || stats.loading?.start || 0;
    const end = stats.loading?.end || 0;
    const ms = end - start;
    if (bytes > 50_000 && ms > 0) {
      samples.push((bytes * 8 * 1000) / ms);
      if (samples.length > 8) samples.shift();
    }
  };
  hls.on(HlsClass.Events.MANIFEST_PARSED, onManifest);
  hls.on(HlsClass.Events.FRAG_LOADED, onFrag);

  const jumpNow = () => decide(true);
  const timer = window.setInterval(() => { if (!video.paused) decide(false); }, 2000);
  const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(jumpNow) : null;
  const target = opts.box();
  if (resize && target) resize.observe(target);
  document.addEventListener("fullscreenchange", jumpNow);
  document.addEventListener("webkitfullscreenchange", jumpNow as EventListener);
  window.addEventListener(QUALITY_EVENT, jumpNow);

  return {
    setManual(index: number) {
      manual = index;
      if (index >= 0) {
        hls.autoLevelCapping = -1;
        // Dal frammento successivo: la scelta a mano non interrompe la riproduzione.
        hls.nextLevel = index;
        ceiling = -1;
      } else {
        hls.nextLevel = -1;
        decide(true);
      }
    },
    detach() {
      destroyed = true;
      window.clearInterval(timer);
      resize?.disconnect();
      document.removeEventListener("fullscreenchange", jumpNow);
      document.removeEventListener("webkitfullscreenchange", jumpNow as EventListener);
      window.removeEventListener(QUALITY_EVENT, jumpNow);
      try { hls.off(HlsClass.Events.MANIFEST_PARSED, onManifest); hls.off(HlsClass.Events.FRAG_LOADED, onFrag); } catch { /* distrutto */ }
    },
  };
}
