// @ts-nocheck
import { isTvBrowser, pickNext } from "./tvNavigation";

const rect = (left: number, top: number, width = 100, height = 60) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
const el = (name: string) => ({ name }) as unknown as HTMLElement;

describe("navigazione con il telecomando", () => {
  test("riconosce i browser delle TV e non quelli di computer e telefoni", () => {
    expect(isTvBrowser("Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36")).toBe(true);
    expect(isTvBrowser("Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36")).toBe(true);
    expect(isTvBrowser("Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36")).toBe(true);
    expect(isTvBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0")).toBe(false);
    expect(isTvBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)")).toBe(false);
  });

  // Una riga di tre schede e, sotto, una seconda riga spostata.
  const a = el("a"), b = el("b"), c = el("c"), d = el("d"), e = el("e");
  const items = [
    { el: b, rect: rect(120, 0) },
    { el: c, rect: rect(240, 0) },
    { el: d, rect: rect(10, 200) },
    { el: e, rect: rect(250, 200) },
  ];
  const from = rect(0, 0);

  test("destra va alla scheda accanto nella stessa riga, non a quella più lontana", () => {
    expect(pickNext(from, items, "right")).toBe(b);
  });

  test("giù va alla riga sotto, sull'elemento più allineato", () => {
    expect(pickNext(from, items, "down")).toBe(d);
    expect(pickNext(rect(240, 0), [{ el: a, rect: from }, ...items.filter((i) => i.el !== c)], "down")).toBe(e);
  });

  test("destra resta nella fila anche se un elemento di un'altra fila è più vicino", () => {
    const menu = el("menu");
    const far = el("far");
    const row = rect(0, 600, 240, 360);
    const picked = pickNext(row, [{ el: menu, rect: rect(260, 20, 80, 40) }, { el: far, rect: rect(900, 600, 240, 360) }], "right");
    expect(picked).toBe(far);
  });

  test("ai bordi non si muove", () => {
    expect(pickNext(from, items, "left")).toBeNull();
    expect(pickNext(from, items, "up")).toBeNull();
  });
});
