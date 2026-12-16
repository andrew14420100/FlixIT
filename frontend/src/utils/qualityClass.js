// Classe di qualità di una rendition HLS.
//
// I master cinematografici sono spesso più larghi del 16:9: un 4K può essere
// 3840x1600 e la sua rendition "1080p" 1920x800. Usare solo l'altezza grezza
// farebbe passare 2560x1066 (classe 1440p) sotto un tetto 1080p e mostrerebbe
// etichette incoerenti. La classe è quindi l'altezza equivalente 16:9 della
// larghezza, senza mai scendere sotto l'altezza reale (video 4:3 o verticali).
export function qualityClassHeight(width = 0, height = 0) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w && !h) return 0;
  if (!w) return h;
  if (!h) return Math.round((w * 9) / 16);
  return Math.max(h, Math.round((w * 9) / 16));
}

export function qualityLabelForDimensions(width = 0, height = 0) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w || !h) return null;
  const classHeight = qualityClassHeight(w, h);
  let label;
  if (classHeight >= 2000) label = "4K UHD";
  else if (classHeight >= 1400) label = "1440p";
  else if (classHeight >= 1000) label = "1080p";
  else if (classHeight >= 700) label = "720p";
  else label = `${h}p`;
  return { label, width: w, height: h, classHeight };
}

export function levelWithinQualityCap(level, cap) {
  if (!cap) return true;
  const classHeight = qualityClassHeight(level?.width, level?.height);
  // Piccola tolleranza per arrotondamenti delle rendition (es. 1078/1094).
  return classHeight > 0 && classHeight <= Number(cap) + 8;
}

/**
 * Pavimento ABR condizionato (valore per `config.minAutoBitrate` di hls.js).
 *
 * Le rendition Bunny hanno BANDWIDTH di picco ~2,8-3x l'AVERAGE-BANDWIDTH
 * (es. Stranger Things S2E1 2160p: picco 29,96 Mbps, media 10,34 Mbps).
 * Finché il buffer è sotto due frammenti hls.js giudica i livelli sul picco,
 * quindi con una rete da 15-30 Mbps scendeva di uno o più gradini pur
 * potendo sostenere in media il massimo del piano: immagine a quadrettoni
 * per qualche frammento, poi risalita.
 *
 * Se la banda misurata sostiene con margine la media del livello massimo
 * consentito dal piano e il buffer è sano, l'ABR non scende sotto il gradino
 * immediatamente inferiore a quel massimo (admin/Unlimited: 1440p, Pro:
 * 720p, Base/free: 480p). Con isteresi: si attiva a 1,25x la media con 8 s
 * di buffer, si rilascia sotto 1,05x o sotto 4 s, così su rete davvero
 * lenta la discesa resta libera e non si crea rebuffering.
 * Restituisce 0 = nessun pavimento.
 */
export function abrFloorMinBitrate(levels, topIndex, bandwidthEstimate, bufferAheadSec, floored = false) {
  if (!Array.isArray(levels) || !Number.isInteger(topIndex) || topIndex <= 0) return 0;
  const top = levels[topIndex];
  if (!top) return 0;
  const topClass = qualityClassHeight(top.width, top.height);
  if (!topClass) return 0;

  let floor = null;
  let floorClass = 0;
  for (const level of levels) {
    const classHeight = qualityClassHeight(level?.width, level?.height);
    if (!classHeight || classHeight >= topClass) continue;
    if (classHeight > floorClass
      || (classHeight === floorClass && (Number(level.bitrate) || 0) > (Number(floor?.bitrate) || 0))) {
      floor = level;
      floorClass = classHeight;
    }
  }
  if (!floor || !(Number(floor.bitrate) > 0)) return 0;

  const averageTop = Number(top.averageBitrate) || Number(top.bitrate) || 0;
  const estimate = Number(bandwidthEstimate) || 0;
  const buffer = Number(bufferAheadSec) || 0;
  if (!averageTop || !estimate) return 0;

  const active = floored
    ? estimate >= averageTop * 1.05 && buffer >= 4
    : estimate >= averageTop * 1.25 && buffer >= 8;
  return active ? Number(floor.bitrate) : 0;
}
