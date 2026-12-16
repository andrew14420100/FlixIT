// @ts-nocheck
/**
 * Immagine hover composita: backdrop + logo del titolo disegnati insieme su
 * canvas (logo "baked-in" dentro l'immagine, non overlay HTML), con
 * gradiente scuro in basso a sinistra. Cache in memoria per coppia
 * backdrop/logo. Se le immagini non sono leggibili da canvas (CORS) si
 * riprova tramite il proxy same-origin; se anche quello fallisce si
 * restituisce null e la card mostra il backdrop normale.
 */

const CACHE_LIMIT = 60;
const cache = new Map();

export function logoPlacement(canvasWidth, canvasHeight, logoWidth, logoHeight) {
  // Come foto di riferimento: logo grande a sinistra, centrato in verticale
  // dentro l'immagine 16:9 (key art pulita, niente UI sopra).
  const margin = Math.round(canvasWidth * 0.05);
  const maxWidth = canvasWidth * 0.46;
  const maxHeight = canvasHeight * 0.44;
  const scale = Math.min(maxWidth / logoWidth, maxHeight / logoHeight);
  const width = Math.floor(logoWidth * scale);
  const height = Math.floor(logoHeight * scale);
  return { x: margin, y: Math.round((canvasHeight - height) / 2), width, height };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

async function loadReadable(src) {
  try {
    return await loadImage(src);
  } catch {
    // Host senza CORS (es. artwork non-TMDB): proxy same-origin se presente.
    if (/^https?:\/\//i.test(src) && !src.includes("/api/public/artwork-proxy")) {
      return loadImage(`/api/public/artwork-proxy?url=${encodeURIComponent(src)}`);
    }
    throw new Error("immagine non leggibile");
  }
}

async function buildComposite(backdropUrl, logoUrl) {
  const [backdrop, logo] = await Promise.all([loadReadable(backdropUrl), loadReadable(logoUrl)]);
  const width = 1280;
  const height = 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Backdrop a copertura (crop centrale 16:9).
  const scale = Math.max(width / backdrop.naturalWidth, height / backdrop.naturalHeight);
  const drawWidth = backdrop.naturalWidth * scale;
  const drawHeight = backdrop.naturalHeight * scale;
  ctx.drawImage(backdrop, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);

  // Velo scuro a sinistra per leggibilità logo, immagine pulita a destra.
  const bottom = ctx.createLinearGradient(0, height * 0.55, 0, height);
  bottom.addColorStop(0, "rgba(0,0,0,0)");
  bottom.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 0, width, height);
  const left = ctx.createLinearGradient(0, 0, width * 0.68, 0);
  left.addColorStop(0, "rgba(0,0,0,0.55)");
  left.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, width, height);

  const placement = logoPlacement(width, height, logo.naturalWidth, logo.naturalHeight);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.drawImage(logo, placement.x, placement.y, placement.width, placement.height);
  ctx.restore();

  // toBlob solleva/lancia null se il canvas è tainted (CORS): fallback.
  const blob = await new Promise((resolve) => {
    try { canvas.toBlob(resolve, "image/jpeg", 0.88); } catch { resolve(null); }
  });
  return blob ? URL.createObjectURL(blob) : null;
}

const BADGE_VERSION = "appena-aggiunto-v3-gerarchia";

export function badgePlacement(canvasWidth, canvasHeight, stacked = false) {
  // Secondario e discreto nell'angolo, ma leggibile sul telefono: poster
  // mostrato ~164 px da canvas 500 => badge ~20 px, testo ~9,5 px (la
  // qualità HTML resta più grande: 23 px). Niente alone.
  const margin = Math.round(canvasWidth * 0.035);
  const height = Math.round(canvasWidth * (canvasHeight > canvasWidth ? 0.125 : 0.075));
  return { x: margin, y: stacked ? margin + height + Math.round(canvasWidth * 0.03) : margin, height };
}

async function buildBadgedCover(coverUrl, portrait, stacked) {
  const cover = await loadReadable(coverUrl);
  const width = portrait ? 500 : 640;
  const height = portrait ? 750 : 360;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const scale = Math.max(width / cover.naturalWidth, height / cover.naturalHeight);
  const drawWidth = cover.naturalWidth * scale;
  const drawHeight = cover.naturalHeight * scale;
  ctx.drawImage(cover, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);

  // Pillola rossa «Appena aggiunto» in alto a sinistra, stessa posizione
  // del badge CSS (sotto «In arrivo» se stacked), disegnata nell'immagine.
  const { x, y, height: badgeHeight } = badgePlacement(width, height, stacked);
  let fontSize = Math.round(badgeHeight * 0.46);
  const setFont = () => { ctx.font = `800 ${fontSize}px Inter, -apple-system, "Segoe UI", sans-serif`; };
  setFont();
  const dot = Math.round(badgeHeight * 0.30);
  const gap = Math.round(badgeHeight * 0.26);
  const padding = Math.round(badgeHeight * 0.42);
  let textWidth = ctx.measureText("Appena aggiunto").width;
  const maxBadgeWidth = width - x * 2;
  if (padding * 2 + dot + gap + textWidth > maxBadgeWidth) {
    fontSize = Math.max(10, Math.floor(fontSize * (maxBadgeWidth - padding * 2 - dot - gap) / textWidth));
    setFont();
    textWidth = ctx.measureText("Appena aggiunto").width;
  }
  const badgeWidth = Math.min(maxBadgeWidth, Math.round(padding * 2 + dot + gap + textWidth));
  const gradient = ctx.createLinearGradient(x, y, x + badgeWidth, y + badgeHeight);
  gradient.addColorStop(0, "#e8262f");
  gradient.addColorStop(0.55, "#e50914");
  gradient.addColorStop(1, "#b00610");
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = Math.round(badgeHeight * 0.16);
  ctx.shadowOffsetY = Math.round(badgeHeight * 0.12);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.roundRect(x, y, badgeWidth, badgeHeight, badgeHeight / 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = Math.max(1, badgeHeight * 0.04);
  ctx.beginPath();
  ctx.roundRect(x, y, badgeWidth, badgeHeight, badgeHeight / 2);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x + padding + dot / 2, y + badgeHeight / 2, dot / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.fillText("Appena aggiunto", x + padding + dot + gap, y + badgeHeight / 2 + 1);

  const blob = await new Promise((resolve) => {
    try { canvas.toBlob(resolve, "image/jpeg", 0.88); } catch { resolve(null); }
  });
  return blob ? URL.createObjectURL(blob) : null;
}

/** Copertina con badge «Appena aggiunto» già dentro l'immagine (cache). */
export function badgedCoverUrl(coverUrl, portrait = true, stacked = false) {
  if (!coverUrl || typeof document === "undefined") return Promise.resolve(null);
  const key = `${coverUrl}|${BADGE_VERSION}|${portrait ? "p" : "l"}|${stacked ? "s" : ""}`;
  if (!cache.has(key)) {
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      const evicted = cache.get(oldest);
      cache.delete(oldest);
      Promise.resolve(evicted).then((url) => { if (url) URL.revokeObjectURL(url); }).catch(() => {});
    }
    cache.set(key, buildBadgedCover(coverUrl, portrait, stacked).catch(() => null));
  }
  return cache.get(key);
}

export function compositeArtworkUrl(backdropUrl, logoUrl) {
  if (!backdropUrl || !logoUrl || typeof document === "undefined") return Promise.resolve(null);
  const key = `${backdropUrl}|${logoUrl}|logo-left-v2`;
  if (!cache.has(key)) {
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      const evicted = cache.get(oldest);
      cache.delete(oldest);
      Promise.resolve(evicted).then((url) => { if (url) URL.revokeObjectURL(url); }).catch(() => {});
    }
    cache.set(key, buildComposite(backdropUrl, logoUrl).catch(() => null));
  }
  return cache.get(key);
}
