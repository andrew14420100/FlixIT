// @ts-nocheck
import { __resetVideoBudget, autoplayAllowed, claimPlayback, prefersNativeHls, saveDataMode } from "./videoBudget";

function owner(log, name) {
  return { pause: () => log.push(name + ":pausa"), resume: () => log.push(name + ":riprende") };
}

function setUserAgent(ua) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
}

describe("Un solo video alla volta", () => {
  beforeEach(() => __resetVideoBudget());

  test("il nuovo video mette in pausa il precedente, che riprende quando il nuovo si chiude", () => {
    const log = [];
    const hero = owner(log, "hero");
    const card = owner(log, "card");
    claimPlayback(hero);
    const releaseCard = claimPlayback(card);
    expect(log).toEqual(["hero:pausa"]);
    releaseCard();
    expect(log).toEqual(["hero:pausa", "hero:riprende"]);
  });

  test("chiudere un video in pausa non fa ripartire nulla", () => {
    const log = [];
    const hero = owner(log, "hero");
    const a = owner(log, "a");
    const b = owner(log, "b");
    claimPlayback(hero);
    const releaseA = claimPlayback(a);
    const releaseB = claimPlayback(b);
    releaseA();
    expect(log).toEqual(["hero:pausa", "a:pausa"]);
    releaseB();
    expect(log[log.length - 1]).toBe("hero:riprende");
  });
});

describe("Riduci movimento e risparmio dati", () => {
  const setMotion = (reduce) => {
    window.matchMedia = (query) => ({ matches: reduce && query.includes("reduce"), addEventListener() {}, removeEventListener() {} });
  };
  const setConnection = (value) => Object.defineProperty(window.navigator, "connection", { value, configurable: true });

  test("niente avvio automatico con riduci movimento", () => {
    setMotion(true);
    setConnection(undefined);
    expect(autoplayAllowed()).toBe(false);
  });

  test("niente avvio automatico con risparmio dati o rete 2G", () => {
    setMotion(false);
    setConnection({ saveData: true });
    expect(saveDataMode()).toBe(true);
    setConnection({ effectiveType: "2g" });
    expect(autoplayAllowed()).toBe(false);
    setConnection({ effectiveType: "4g" });
    expect(autoplayAllowed()).toBe(true);
  });
});

describe("HLS di sistema sui dispositivi Apple", () => {
  const video = (answer) => ({ canPlayType: () => answer });

  test("iPhone e Safari usano il lettore di sistema", () => {
    setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1");
    expect(prefersNativeHls(video("maybe"))).toBe(true);
    setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15");
    expect(prefersNativeHls(video("maybe"))).toBe(true);
  });

  test("Chrome su Android e su Mac usano hls.js anche se dichiarano HLS", () => {
    setUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36");
    expect(prefersNativeHls(video("maybe"))).toBe(false);
    setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36");
    expect(prefersNativeHls(video("maybe"))).toBe(false);
  });

  test("senza supporto HLS si resta su hls.js", () => {
    setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1");
    expect(prefersNativeHls(video(""))).toBe(false);
  });
});
