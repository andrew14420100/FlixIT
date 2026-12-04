// @ts-nocheck
import { decideCeiling, deviceTier, dropsTiedToResolution, safeBandwidth } from "./adaptiveQuality";

// Scala di livelli come quella delle anteprime Apple (2,39:1), dal più leggero al 4K.
const LEVELS = [
  { width: 556, height: 232, bitrate: 600_000 },
  { width: 706, height: 294, bitrate: 1_100_000 },
  { width: 864, height: 360, bitrate: 1_800_000 },
  { width: 1186, height: 494, bitrate: 3_000_000 },
  { width: 1484, height: 618, bitrate: 5_000_000 },
  { width: 1920, height: 800, bitrate: 8_000_000 },
  { width: 3840, height: 1600, bitrate: 20_000_000 },
];
const w = (i) => LEVELS[i].width;
const base = {
  levels: LEVELS, box: { width: 1347, height: 618 }, dpr: 1, zoom: 1, cover: true,
  bandwidth: 40_000_000, samples: [], bufferAhead: 10, droppedRatio: 0, framesInWindow: 120,
  tier: "high", saveData: false, visibleRatio: 1, pref: "auto", mode: "background",
  playing: -1, ceiling: -1, jump: true,
};
const decide = (over) => decideCeiling({ ...base, ...over });

describe("Qualità adattiva dei trailer", () => {
  test("copertina desktop 1440: il livello che copre i pixel mostrati, non di più", () => {
    expect(w(decide({}).ceiling)).toBe(1484);
  });

  test("schermo intero su un 4K: la massima risoluzione della fonte", () => {
    expect(w(decide({ mode: "fullscreen", box: { width: 1920, height: 1080 }, dpr: 2, cover: false }).ceiling)).toBe(3840);
  });

  test("avvio manuale in massima qualità: il livello più alto anche in un riquadro piccolo", () => {
    expect(w(decide({ mode: "manual", pref: "max", box: { width: 800, height: 450 }, cover: false }).ceiling)).toBe(3840);
  });

  test("telefono potente in verticale: nitido (Full HD) ma niente 4K di sfondo", () => {
    expect(w(decide({ box: { width: 412, height: 804 }, dpr: 2.625, zoom: 1.2 }).ceiling)).toBe(1920);
  });

  test("televisore o monitor grande e potente: il 4K di sfondo è permesso", () => {
    expect(w(decide({ box: { width: 1920, height: 880 }, dpr: 2 }).ceiling)).toBe(3840);
  });

  test("rete cellulare: anteprime di sfondo entro 1500 px, schermo intero invariato", () => {
    expect(w(decide({ cellular: true, box: { width: 412, height: 804 }, dpr: 2.625, zoom: 1.2 }).ceiling)).toBe(1484);
    expect(w(decide({ cellular: true, mode: "fullscreen", box: { width: 1920, height: 1080 }, dpr: 2, cover: false }).ceiling)).toBe(3840);
    expect(w(decide({ cellular: true, pref: "max", box: { width: 412, height: 804 }, dpr: 2.625 }).ceiling)).toBeGreaterThan(1484);
  });

  test("dispositivo poco potente: niente 4K, ma Full HD resta disponibile", () => {
    expect(w(decide({ tier: "low", box: { width: 1920, height: 880 }, dpr: 2 }).ceiling)).toBe(1920);
  });

  test("risparmio dati: anteprime leggere, video della scheda fino a 720p", () => {
    expect(w(decide({ pref: "saver" }).ceiling)).toBeLessThanOrEqual(854);
    expect(w(decide({ saveData: true }).ceiling)).toBeLessThanOrEqual(854);
    expect(w(decide({ pref: "saver", mode: "manual", box: { width: 1440, height: 810 }, cover: false }).ceiling)).toBeLessThanOrEqual(1280);
  });

  test("rete lenta: il tetto non supera ciò che la banda regge", () => {
    expect(LEVELS[decide({ bandwidth: 2_500_000 }).ceiling].bitrate).toBeLessThanOrEqual(2_000_000);
  });

  test("rete irregolare: si conta su meno banda della media", () => {
    const steady = safeBandwidth(6_000_000, [6e6, 6e6, 6e6, 6e6]);
    const unstable = safeBandwidth(6_000_000, [12e6, 1e6, 9e6, 2e6]);
    expect(unstable).toBeLessThan(steady);
    expect(decide({ bandwidth: 6_000_000, samples: [12e6, 1e6, 9e6, 2e6] }).ceiling).toBeLessThan(decide({ bandwidth: 6_000_000, samples: [6e6, 6e6, 6e6, 6e6] }).ceiling);
  });

  test("fotogrammi persi o buffer quasi vuoto: scende di un gradino rispetto al livello in riproduzione", () => {
    expect(decide({ playing: 4, ceiling: 4, jump: false, droppedRatio: 0.12, framesInWindow: 60 }).ceiling).toBe(3);
    expect(decide({ playing: 4, ceiling: 4, jump: false, bufferAhead: 1 }).ceiling).toBe(3);
  });

  test("all'avvio un buffer corto è normale: non fa scendere la qualità", () => {
    expect(decide({ playing: 4, ceiling: 4, jump: false, bufferAhead: 0.8, settled: false }).ceiling).toBe(4);
    expect(decide({ playing: 4, ceiling: 4, jump: false, bufferAhead: 0.8, settled: true }).ceiling).toBe(3);
  });

  test("risale un gradino alla volta e solo con buffer pieno, nessuna perdita e video visibile", () => {
    expect(decide({ playing: 2, ceiling: 2, jump: false }).ceiling).toBe(3);
    expect(decide({ playing: 2, ceiling: 2, jump: false, bufferAhead: 3 }).ceiling).toBe(2);
    expect(decide({ playing: 2, ceiling: 2, jump: false, visibleRatio: 0.3 }).ceiling).toBe(2);
  });

  test("avvio direttamente al livello che la banda regge", () => {
    const d = decide({ bandwidth: 5_000_000 });
    expect(LEVELS[d.start].bitrate).toBeLessThanOrEqual(4_000_000);
    expect(d.start).toBeLessThanOrEqual(d.ceiling);
  });

  test("perdite che non dipendono dalla risoluzione: si resta nitidi invece di scendere a cascata", () => {
    // 1484 → 1186 con le stesse perdite (55%): a 1186 non si scende oltre.
    const drops = { 4: 0.55, 3: 0.54 };
    expect(dropsTiedToResolution(drops, 3, 0.54)).toBe(false);
    // Non scende a 864 e torna al livello che serve allo schermo, perché sopra le perdite erano uguali.
    expect(w(decide({ playing: 3, ceiling: 3, jump: false, droppedRatio: 0.54, framesInWindow: 50, dropsByLevel: drops }).ceiling)).toBe(1484);
  });

  test("anche saltando livelli: se in alto si perdeva lo stesso, non si continua a scendere", () => {
    // misurato a 1484 (indice 4), ora a 778 (indice 2) con le stesse perdite e 864 mai riprodotto
    expect(dropsTiedToResolution({ 4: 0.47 }, 2, 0.45)).toBe(false);
    expect(decide({ playing: 2, ceiling: 2, jump: false, droppedRatio: 0.45, framesInWindow: 50, dropsByLevel: { 4: 0.47 } }).ceiling).toBeGreaterThan(1);
  });

  test("perdite che calano scendendo: la discesa resta", () => {
    const drops = { 4: 0.3, 3: 0.05 };
    expect(dropsTiedToResolution({ 4: 0.3 }, 4, 0.3)).toBe(true);
    // a 1186 si perde poco: non risale a 1484, dove si perdeva molto.
    expect(decide({ playing: 3, ceiling: 3, jump: false, droppedRatio: 0.05, framesInWindow: 50, dropsByLevel: drops }).ceiling).toBe(3);
  });

  test("più varianti alla stessa risoluzione: anteprima la più leggera, schermo intero la più ricca", () => {
    const ladder = [
      { width: 1484, height: 618, bitrate: 3_000_000 },
      { width: 1920, height: 800, bitrate: 4_000_000 },
      { width: 1920, height: 800, bitrate: 5_200_000 },
      { width: 1920, height: 800, bitrate: 6_900_000 },
    ];
    const bg = decideCeiling({ ...base, levels: ladder, box: { width: 1440, height: 900 } });
    expect(ladder[bg.ceiling].width).toBe(1920);
    expect(ladder[bg.ceiling].bitrate).toBe(4_000_000);
    const fs = decideCeiling({ ...base, levels: ladder, mode: "fullscreen", cover: false, box: { width: 1920, height: 1080 } });
    expect(ladder[fs.ceiling].bitrate).toBe(6_900_000);
  });

  test("prestazioni del dispositivo dai suoi dati", () => {
    expect(deviceTier(4, 4)).toBe("low");
    expect(deviceTier(8, 8)).toBe("high");
    expect(deviceTier(6, 6)).toBe("mid");
    expect(deviceTier(8, undefined)).toBe("high");
  });
});
