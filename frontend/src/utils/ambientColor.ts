// Colori per la luce ambientale dell'hero (effetto LED dietro il monitor):
// medie dei bordi di un frame video/immagine campionato su canvas piccolo.

export type Rgb = { r: number; g: number; b: number };
export type EdgeColors = { left: Rgb; right: Rgb; top: Rgb; bottom: Rgb };

export const AMBIENT_FALLBACK: EdgeColors = {
  left: { r: 120, g: 24, b: 40 },
  right: { r: 52, g: 32, b: 110 },
  top: { r: 70, g: 30, b: 90 },
  bottom: { r: 90, g: 20, b: 36 },
};

function average(data: Uint8ClampedArray, width: number, x0: number, x1: number, y0: number, y1: number): Rgb {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
    }
  }
  if (!n) return { r: 0, g: 0, b: 0 };
  return { r: r / n, g: g / n, b: b / n };
}

/** Rende il colore leggibile come alone: satura e alza i toni troppo scuri. */
export function boostColor({ r, g, b }: Rgb): Rgb {
  const max = Math.max(r, g, b, 1);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  const factor = Math.min(2.2, Math.max(1, 150 / max)) * (1 + saturation * 0.35);
  const clamp = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  return { r: clamp(r * factor), g: clamp(g * factor), b: clamp(b * factor) };
}

export function edgeColorsFromPixels(data: Uint8ClampedArray, width: number, height: number): EdgeColors {
  if (!width || !height || data.length < width * height * 4) return AMBIENT_FALLBACK;
  const stripX = Math.max(1, Math.round(width * 0.18));
  const stripY = Math.max(1, Math.round(height * 0.22));
  return {
    left: boostColor(average(data, width, 0, stripX, 0, height)),
    right: boostColor(average(data, width, width - stripX, width, 0, height)),
    top: boostColor(average(data, width, 0, width, 0, stripY)),
    bottom: boostColor(average(data, width, 0, width, height - stripY, height)),
  };
}

export function rgbCss({ r, g, b }: Rgb, alpha = 1): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
}

/** Campiona un video o un'immagine già caricati; null se il canvas è tainted (CORS). */
export function sampleEdgeColors(source: CanvasImageSource, width = 48, height = 27): EdgeColors | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    return edgeColorsFromPixels(pixels.data, width, height);
  } catch {
    return null;
  }
}
