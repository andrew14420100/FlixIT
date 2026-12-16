// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "fs";
import path from "path";
import TrailerPlayer from "./TrailerPlayer";

jest.mock("src/hooks/useResolvedTrailer", () => () => ({ url: null }));
jest.mock("src/utils/videoBudget", () => ({
  claimPlayback: () => () => {},
  pageSettled: () => Promise.resolve(),
  prefersNativeHls: () => false,
}));
jest.mock("src/utils/loadHls", () => () => Promise.reject(new Error("no hls in test")));
jest.mock("src/utils/adaptiveEngine", () => ({
  attachAdaptiveQuality: () => ({ detach() {} }),
  rememberedBandwidth: () => 0,
}));

test("hero trailer: poster copertina, niente fondo nero, onPlaying solo a primo fotogramma", async () => {
  // jsdom non implementa load()/pause(): il cleanup del player li chiama.
  window.HTMLMediaElement.prototype.load = jest.fn();
  window.HTMLMediaElement.prototype.pause = jest.fn();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  const onPlaying = jest.fn();
  try {
    await act(async () => {
      root.render(
        <TrailerPlayer
          videoKey="https://cdn.example/trailer.mp4"
          poster="https://img.example/copertina.jpg"
          playing={false}
          onPlaying={onPlaying}
        />
      );
    });
    const box = host.querySelector('[data-testid="trailer-player"]');
    const video = host.querySelector("video");
    expect(box).not.toBeNull();
    expect(video.getAttribute("poster")).toBe("https://img.example/copertina.jpg");
    expect(box.style.background).toBe("transparent");
    expect(video.style.background).toBe("transparent");

    // «playing» da solo non basta: finché il primo fotogramma non è presentato
    // (requestVideoFrameCallback) la hero deve tenere la copertina.
    let presentFrame = null;
    video.requestVideoFrameCallback = (cb) => { presentFrame = cb; return 1; };
    act(() => { video.dispatchEvent(new Event("playing")); });
    expect(presentFrame).not.toBeNull();
    expect(onPlaying).not.toHaveBeenCalled();

    act(() => { presentFrame(); });
    expect(onPlaying).toHaveBeenCalledTimes(1);

    // Ripresa successiva: il fotogramma c'è già, segnalazione immediata.
    act(() => { video.dispatchEvent(new Event("playing")); });
    expect(onPlaying).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("CSS hero: nessun fondo nero sul trailer e copertina mai spenta in crossfade", () => {
  const read = (name) => fs.readFileSync(path.join(process.cwd(), "src/components", name), "utf8");
  for (const name of [
    "NetflixHeroExact.css",
    "NetflixHeroFinal.css",
    "NetflixHeroSelections.css",
    "HomeHeroRuntimeFixes.css",
    "ScHomeViewportTuning.css",
  ]) {
    const css = read(name);
    expect(css).not.toMatch(/background:\s*#000/);
    expect(css).not.toMatch(/background:\s*#111/);
  }
  // Le regole «trailer in riproduzione» devono lasciare la copertina opaca sotto.
  for (const name of ["NetflixHeroSelections.css", "HomeHeroRuntimeFixes.css"]) {
    const css = read(name);
    const backdropRules = css.match(/hero-backdrop[^{]*\{[^}]*\}/g) || [];
    for (const rule of backdropRules) expect(rule).not.toMatch(/opacity:\s*0/);
  }
});
