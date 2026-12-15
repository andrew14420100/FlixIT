// @ts-nocheck
import { edgeColorsFromPixels, boostColor } from "./ambientColor";

test("medie dei bordi: sinistra rossa, destra blu", () => {
  const width = 10;
  const height = 10;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const red = x < width / 2;
      data[i] = red ? 200 : 0;
      data[i + 1] = 0;
      data[i + 2] = red ? 0 : 200;
      data[i + 3] = 255;
    }
  }
  const colors = edgeColorsFromPixels(data, width, height);
  expect(colors.left.r).toBeGreaterThan(colors.left.b);
  expect(colors.right.b).toBeGreaterThan(colors.right.r);
});

test("boost alza i toni scuri senza uscire da 0-255", () => {
  const boosted = boostColor({ r: 20, g: 5, b: 5 });
  expect(boosted.r).toBeGreaterThan(20);
  expect(boosted.r).toBeLessThanOrEqual(255);
});
