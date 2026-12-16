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
