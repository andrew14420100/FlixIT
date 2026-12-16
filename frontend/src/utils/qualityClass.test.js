import {
  abrFloorMinBitrate,
  levelWithinQualityCap,
  qualityClassHeight,
  qualityLabelForDimensions,
} from "./qualityClass";

describe("classe qualità rendition cinematografiche", () => {
  test("3840x1600 è 4K anche se l'altezza grezza non è 2160", () => {
    expect(qualityClassHeight(3840, 1600)).toBe(2160);
    expect(qualityLabelForDimensions(3840, 1600).label).toBe("4K UHD");
  });

  test("2560x1066 è classe 1440p e non passa sotto il tetto Pro 1080p", () => {
    expect(qualityClassHeight(2560, 1066)).toBe(1440);
    expect(qualityLabelForDimensions(2560, 1066).label).toBe("1440p");
    expect(levelWithinQualityCap({ width: 2560, height: 1066 }, 1080)).toBe(false);
    expect(levelWithinQualityCap({ width: 1920, height: 800 }, 1080)).toBe(true);
  });

  test("1280x534 è classe 720p per Base/free", () => {
    expect(qualityLabelForDimensions(1280, 534).label).toBe("720p");
    expect(levelWithinQualityCap({ width: 1280, height: 534 }, 720)).toBe(true);
    expect(levelWithinQualityCap({ width: 1920, height: 800 }, 720)).toBe(false);
  });

  test("un contenuto con massimo 2560x1440 non viene etichettato 4K", () => {
    expect(qualityLabelForDimensions(2560, 1440).label).toBe("1440p");
  });
});

describe("pavimento ABR condizionato (ladder reale Stranger Things S2E1)", () => {
  // Master Bunny live 16 dic 2026: bitrate = BANDWIDTH di picco,
  // averageBitrate = AVERAGE-BANDWIDTH. Livelli in ordine crescente (hls.js).
  const levels = [
    { width: 428, height: 214, bitrate: 1111845, averageBitrate: 393457 },
    { width: 640, height: 320, bitrate: 1440143, averageBitrate: 614307 },
    { width: 856, height: 428, bitrate: 2515173, averageBitrate: 948598 },
    { width: 1280, height: 640, bitrate: 4915782, averageBitrate: 1624664 },
    { width: 1920, height: 960, bitrate: 8413587, averageBitrate: 3054070 },
    { width: 2560, height: 1280, bitrate: 13470228, averageBitrate: 4834036 },
    { width: 3840, height: 1920, bitrate: 29963180, averageBitrate: 10342000 },
  ];

  test("admin/Unlimited (top 2160p): rete 15 Mbps e buffer sano, mai sotto 1440p", () => {
    expect(abrFloorMinBitrate(levels, 6, 15_000_000, 12)).toBe(13470228);
  });

  test("sotto 1,25x la media del top (12,93 Mbps) il pavimento non si attiva", () => {
    expect(abrFloorMinBitrate(levels, 6, 12_000_000, 12)).toBe(0);
    expect(abrFloorMinBitrate(levels, 6, 30_000_000, 6)).toBe(0); // buffer < 8 s
  });

  test("isteresi: attivo resta finché banda >= 1,05x media e buffer >= 4 s", () => {
    expect(abrFloorMinBitrate(levels, 6, 11_000_000, 5, true)).toBe(13470228);
    expect(abrFloorMinBitrate(levels, 6, 10_000_000, 5, true)).toBe(0);
    expect(abrFloorMinBitrate(levels, 6, 20_000_000, 3, true)).toBe(0);
  });

  test("Pro (top 1080p) pavimento 720p, Base/free (top 720p) pavimento 480p", () => {
    expect(abrFloorMinBitrate(levels, 4, 5_000_000, 10)).toBe(4915782);
    expect(abrFloorMinBitrate(levels, 3, 3_000_000, 10)).toBe(2515173);
  });

  test("nessun pavimento senza gradino inferiore o senza stima banda", () => {
    expect(abrFloorMinBitrate(levels, 0, 50_000_000, 30)).toBe(0);
    expect(abrFloorMinBitrate(levels, 6, 0, 30)).toBe(0);
    expect(abrFloorMinBitrate([], 6, 50_000_000, 30)).toBe(0);
  });
});
