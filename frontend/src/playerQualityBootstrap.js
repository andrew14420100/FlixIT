// Dove Guardarlo plan-aware HLS quality enforcement (attivo dal 15 dic 2026).
// Free/anonimi e Base: max 720p. Pro: max 1080p. Unlimited: max 4K.
// Admin/superadmin: nessuna limitazione. I contenuti sono solo 4K su Bunny,
// che crea le rendition più basse: qui si scelgono i livelli HLS.
// La riproduzione parte già dal livello massimo consentito dal piano
// (startLevel), restando adattiva in discesa se la rete cala.
// The cap is applied to ABR and manual level changes, not only to the UI.
import Hls from "hls.js";
import { abrFloorMinBitrate, levelWithinQualityCap, qualityClassHeight } from "src/utils/qualityClass";

const PATCH_FLAG = "__flixitPlanQualityPatched";
const SOURCE_FLAG = "__flixitPlanStartApplied";
const QUALITY_CAP_KEY = "flixit_max_quality_height";
const INSTANCES = new Set();

function readCap() {
  try {
    const value = Number(localStorage.getItem(QUALITY_CAP_KEY));
    if (value === 0) return 0;
    if (Number.isFinite(value) && value >= 144) return value;
  } catch {}
  return 720;
}

function levelHeight(level) {
  // Classe equivalente 16:9: 2560x1066 è 1440p, non 1080p.
  return qualityClassHeight(level?.width, level?.height);
}

function bestAllowedIndex(hls, requestedIndex = null) {
  const levels = Array.isArray(hls?.levels) ? hls.levels : [];
  if (!levels.length) return -1;
  const cap = readCap();
  if (!cap) {
    if (Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < levels.length) return requestedIndex;
    let best = 0;
    for (let i = 1; i < levels.length; i += 1) {
      const a = levels[i] || {};
      const b = levels[best] || {};
      const aPixels = (Number(a.width) || 0) * (Number(a.height) || 0);
      const bPixels = (Number(b.width) || 0) * (Number(b.height) || 0);
      if (aPixels > bPixels || (aPixels === bPixels && (Number(a.bitrate) || 0) > (Number(b.bitrate) || 0))) best = i;
    }
    return best;
  }

  if (Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < levels.length) {
    if (levelWithinQualityCap(levels[requestedIndex], cap)) return requestedIndex;
  }

  let best = -1;
  for (let i = 0; i < levels.length; i += 1) {
    if (!levelWithinQualityCap(levels[i], cap)) continue;
    if (best < 0) { best = i; continue; }
    const current = levels[best] || {};
    const candidate = levels[i] || {};
    const currentPixels = (Number(current.width) || 0) * (Number(current.height) || 0);
    const candidatePixels = (Number(candidate.width) || 0) * (Number(candidate.height) || 0);
    if (candidatePixels > currentPixels || (candidatePixels === currentPixels && (Number(candidate.bitrate) || 0) > (Number(current.bitrate) || 0))) best = i;
  }
  if (best >= 0) return best;
  // Nessuna rendition entro il tetto (Bunny non ha ancora creato quelle
  // basse): si riproduce la più bassa disponibile, mai bloccati.
  let lowest = 0;
  for (let i = 1; i < levels.length; i += 1) {
    if ((levelHeight(levels[i]) || Number.MAX_SAFE_INTEGER) < (levelHeight(levels[lowest]) || Number.MAX_SAFE_INTEGER)) lowest = i;
  }
  return lowest;
}

function bufferAheadSec(hls) {
  const media = hls?.media;
  if (!media?.buffered) return 0;
  const now = Number(media.currentTime) || 0;
  let ahead = 0;
  try {
    for (let i = 0; i < media.buffered.length; i += 1) {
      if (media.buffered.start(i) <= now + 0.2 && media.buffered.end(i) > now) {
        ahead = Math.max(ahead, media.buffered.end(i) - now);
      }
    }
  } catch {}
  return ahead;
}

// Pavimento ABR condizionato: con banda e buffer sani l'ABR non scende
// sotto il gradino inferiore al massimo del piano (vedi abrFloorMinBitrate).
// La scelta manuale dell'utente non viene mai scavalcata.
function updateAbrFloor(hls) {
  if (!hls?.config) return;
  let next = 0;
  if (!hls.__dgTrailer && !hls.__flixitManualQuality && hls.levels?.length) {
    next = abrFloorMinBitrate(
      hls.levels,
      bestAllowedIndex(hls),
      Number(hls.bandwidthEstimate) || 0,
      bufferAheadSec(hls),
      Boolean(hls.__flixitAbrFloored),
    );
  }
  hls.__flixitAbrFloored = next > 0;
  if (hls.config.minAutoBitrate !== next) hls.config.minAutoBitrate = next;
}

function applyCap(hls) {
  if (!hls) return;
  const levels = Array.isArray(hls.levels) ? hls.levels : [];
  if (!levels.length) return;
  const cap = readCap();
  const allowed = bestAllowedIndex(hls);

  // hls.js uses -1 for no ABR ceiling. If a plan is capped and no compliant
  // rendition exists, keep the lowest rendition rather than ever selecting a
  // higher one automatically.
  if (!cap) hls.autoLevelCapping = -1;
  else if (allowed >= 0) hls.autoLevelCapping = allowed;
  else {
    let lowest = 0;
    for (let i = 1; i < levels.length; i += 1) {
      if ((levelHeight(levels[i]) || Number.MAX_SAFE_INTEGER) < (levelHeight(levels[lowest]) || Number.MAX_SAFE_INTEGER)) lowest = i;
    }
    hls.autoLevelCapping = lowest;
  }

  const current = Number(hls.currentLevel);
  if (cap && current >= 0 && !levelWithinQualityCap(levels[current], cap)) {
    const fallback = bestAllowedIndex(hls, current);
    if (fallback >= 0) {
      try { hls.nextLevel = fallback; } catch {}
      try { hls.currentLevel = fallback; } catch {}
    }
  }

  // Se la sessione aggiorna il tetto dopo l'avvio (es. parte come free/Base
  // e poi risulta admin/Unlimited), il player non deve restare a 720/1080p:
  // dal frammento successivo sale al massimo ora consentito. Una scelta
  // manuale più bassa dell'utente non viene mai scavalcata.
  const previousCap = hls.__flixitAppliedCap;
  // Tetto cambiato (login/logout/piano riconosciuto): il pavimento ABR del
  // vecchio piano potrebbe stare sopra il nuovo tetto, va azzerato subito;
  // si riattiva da solo al prossimo frammento se banda e buffer lo reggono.
  if (previousCap !== undefined && cap !== previousCap) {
    hls.__flixitAbrFloored = false;
    if (hls.config) hls.config.minAutoBitrate = 0;
  }
  const capRaised = previousCap !== undefined
    && (cap === 0 ? previousCap !== 0 : previousCap !== 0 && cap > previousCap);
  if (capRaised && !hls.__flixitManualQuality && allowed >= 0) {
    const loadLevel = Number(hls.loadLevel);
    const reference = loadLevel >= 0 ? loadLevel : current;
    if (reference < 0 || levelHeight(levels[reference]) < levelHeight(levels[allowed])) {
      try { hls.nextLevel = allowed; } catch {}
    }
  }
  hls.__flixitAppliedCap = cap;
}

function setUiVisibility() {
  if (typeof document === "undefined") return;
  const cap = readCap();
  document.querySelectorAll('[data-testid^="quality-option-"]').forEach((el) => {
    const testId = String(el.getAttribute("data-testid") || "");
    if (testId === "quality-option-auto") return;
    const height = Number(testId.replace("quality-option-", ""));
    const blocked = Boolean(cap && Number.isFinite(height) && height > cap);
    el.style.display = blocked ? "none" : "";
    el.setAttribute("aria-hidden", blocked ? "true" : "false");
  });
}

function qualityFromUser(user) {
  if (user?.role === "admin" || user?.role === "superadmin") {
    return { tier: user.role, planLabel: "Admin", maxHeight: 0, maxLabel: "4K UHD" };
  }
  const server = user?.playback_quality;
  if (server && (server.max_height === null || Number(server.max_height) > 0)) {
    return { tier: server.tier || "free", planLabel: server.plan_label || "",
      maxHeight: server.max_height === null ? 0 : Number(server.max_height),
      maxLabel: server.max_label || "4K UHD" };
  }
  if (user?.is_premium) {
    const name = ` ${String(user?.premium?.plan_name || "").toLowerCase().replace(/[^a-z]+/g, " ")} `;
    if (name.includes(" unlimited ") || name.includes(" illimitato ")) {
      return { tier: "unlimited", planLabel: "Unlimited", maxHeight: 2160, maxLabel: "4K UHD" };
    }
    if (name.includes(" pro ") || name.includes(" standard ")) {
      return { tier: "pro", planLabel: "Pro", maxHeight: 1080, maxLabel: "1080p" };
    }
    if (name.includes(" base ") || name.includes(" basic ") || name.includes(" mensile ") || name.includes(" annuale ")) {
      return { tier: "base", planLabel: "Base", maxHeight: 720, maxLabel: "720p" };
    }
    return { tier: "unlimited", planLabel: "Premium", maxHeight: 2160, maxLabel: "4K UHD" };
  }
  return { tier: "free", planLabel: "gratuito", maxHeight: 720, maxLabel: "720p" };
}

async function refreshPolicyFromSession() {
  let quality = qualityFromUser(null);
  try {
    const token = localStorage.getItem("user_token");
    if (token) {
      const base = process.env.REACT_APP_BACKEND_URL || "";
      const response = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (response.ok) quality = qualityFromUser(await response.json());
    }
    localStorage.setItem(QUALITY_CAP_KEY, String(quality.maxHeight));
    localStorage.setItem("flixit_quality_plan", JSON.stringify(quality));
    window.dispatchEvent(new CustomEvent("flixit-quality-cap-changed", { detail: quality }));
  } catch {}
  INSTANCES.forEach(applyCap);
  setUiVisibility();
}

if (!Hls.prototype[PATCH_FLAG]) {
  const originalLoadSource = Hls.prototype.loadSource;
  const originalStartLoad = Hls.prototype.startLoad;

  // I trailer (player della scheda) sono materiale promozionale: il limite di qualità del piano vale
  // solo per il player dei contenuti. Un'istanza con __dgTrailer = true non viene limitata.
  Hls.prototype.loadSource = function loadSourceWithPlanCap(url) {
    if (this.__dgTrailer) return originalLoadSource.call(this, url);
    this[SOURCE_FLAG] = false;
    this.__flixitManualQuality = false;
    this.__flixitAppliedCap = undefined;
    this.__flixitAbrFloored = false;
    if (this.config) this.config.minAutoBitrate = 0;
    INSTANCES.add(this);
    if (!this.__flixitPlanManifestHook && typeof this.on === "function") {
      this.__flixitPlanManifestHook = true;
      // Partenza già al massimo consentito dal piano: niente salita lenta
      // da qualità bassa. L'ABR resta libero di scendere se la rete cala.
      this.on(Hls.Events.MANIFEST_PARSED, () => {
        if (this.__dgTrailer) return;
        applyCap(this);
        const best = bestAllowedIndex(this);
        if (best >= 0) {
          try { this.startLevel = best; } catch {}
          this[SOURCE_FLAG] = true;
        }
      });
      // A ogni frammento in buffer rivaluta il pavimento ABR con la banda
      // misurata e il buffer reale (mai la stima iniziale ottimistica).
      this.on(Hls.Events.FRAG_BUFFERED, () => updateAbrFloor(this));
    }
    return originalLoadSource.call(this, url);
  };

  Hls.prototype.startLoad = function startLoadWithPlanCap(startPosition = -1, skipSeekToStartPosition = false) {
    if (this.__dgTrailer) return originalStartLoad.call(this, startPosition, skipSeekToStartPosition);
    const levels = Array.isArray(this.levels) ? this.levels : [];
    if (levels.length > 0) {
      applyCap(this);
      if (!this[SOURCE_FLAG]) {
        const best = bestAllowedIndex(this);
        if (best >= 0) this.startLevel = best;
        this[SOURCE_FLAG] = true;
      }
    }
    return originalStartLoad.call(this, startPosition, skipSeekToStartPosition);
  };

  // Manual quality selection in CustomVideoPlayer sets currentLevel/nextLevel.
  // Clamp those setters too so a Base user cannot bypass the ABR ceiling.
  for (const prop of ["currentLevel", "nextLevel", "loadLevel", "nextAutoLevel"]) {
    const descriptor = Object.getOwnPropertyDescriptor(Hls.prototype, prop);
    if (!descriptor?.set || !descriptor?.get || descriptor.configurable === false) continue;
    Object.defineProperty(Hls.prototype, prop, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set(value) {
        if (this.__dgTrailer) return descriptor.set.call(this, value);
        let nextValue = value;
        const numeric = Number(value);
        const cap = readCap();
        if (cap && Number.isInteger(numeric) && numeric >= 0) {
          const safe = bestAllowedIndex(this, numeric);
          if (safe >= 0) nextValue = safe;
        }
        return descriptor.set.call(this, nextValue);
      },
    });
  }

  Object.defineProperty(Hls.prototype, PATCH_FLAG, {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

if (typeof window !== "undefined") {
  refreshPolicyFromSession();
  window.addEventListener("flixit-auth-changed", refreshPolicyFromSession);
  window.addEventListener("flixit-quality-cap-changed", () => {
    INSTANCES.forEach(applyCap);
    setUiVisibility();
  });
  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(setUiVisibility);
    const startObserver = () => {
      if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) startObserver();
    else window.addEventListener("DOMContentLoaded", startObserver, { once: true });
  }
}
