// @ts-nocheck
import { badgePlacement, compositeArtworkUrl, logoPlacement } from "./compositeArtwork";

test("logo in basso a sinistra entro i limiti della card", () => {
  const wide = logoPlacement(1280, 720, 2000, 500);
  expect(wide.x).toBe(58);
  expect(wide.width).toBeLessThanOrEqual(1280 * 0.42);
  expect(wide.y + wide.height).toBe(720 - 58);
  const tall = logoPlacement(1280, 720, 600, 900);
  expect(tall.height).toBeLessThanOrEqual(720 * 0.30);
  expect(tall.y + tall.height).toBe(720 - 58);
});

test("badge in alto a sinistra, sotto In arrivo se stacked", () => {
  const normal = badgePlacement(500, 750, false);
  expect(normal.x).toBe(20);
  expect(normal.y).toBe(20);
  expect(normal.height).toBeGreaterThan(40);
  const stacked = badgePlacement(500, 750, true);
  expect(stacked.y).toBeGreaterThan(normal.y + normal.height);
  const landscape = badgePlacement(640, 360, false);
  expect(landscape.height).toBeLessThan(normal.height);
});

test("senza backdrop o logo nessuna composita (fallback backdrop)", async () => {
  await expect(compositeArtworkUrl("", "logo.png")).resolves.toBeNull();
  await expect(compositeArtworkUrl("backdrop.jpg", "")).resolves.toBeNull();
});
