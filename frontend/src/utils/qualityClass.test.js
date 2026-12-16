import {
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
