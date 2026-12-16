// @ts-nocheck
import { badgePlacement, compositeArtworkUrl, logoPlacement } from "./compositeArtwork";

test("logo grande a sinistra centrato in verticale, come foto riferimento", () => {
  const wide = logoPlacement(1280, 720, 2000, 500);
  expect(wide.x).toBe(64);
  expect(wide.width).toBeLessThanOrEqual(1280 * 0.46);
  expect(Math.abs(wide.y + wide.height / 2 - 360)).toBeLessThanOrEqual(1);
  const tall = logoPlacement(1280, 720, 600, 900);
  expect(tall.height).toBeLessThanOrEqual(720 * 0.44);
  expect(Math.abs(tall.y + tall.height / 2 - 360)).toBeLessThanOrEqual(1);
});

test("badge in alto a sinistra, sotto In arrivo se stacked", () => {
  const normal = badgePlacement(500, 750, false);
  expect(normal.x).toBe(18);
  expect(normal.y).toBe(18);
  // ~20 px su poster telefono da 164 px: secondario ma leggibile.
  expect(normal.height).toBe(63);
  expect(Math.round(normal.height * 164 / 500)).toBe(21);
  const stacked = badgePlacement(500, 750, true);
  expect(stacked.y).toBeGreaterThan(normal.y + normal.height);
  const landscape = badgePlacement(640, 360, false);
  expect(landscape.height).toBeLessThan(normal.height);
});

test("senza backdrop o logo nessuna composita (fallback backdrop)", async () => {
  await expect(compositeArtworkUrl("", "logo.png")).resolves.toBeNull();
  await expect(compositeArtworkUrl("backdrop.jpg", "")).resolves.toBeNull();
});
