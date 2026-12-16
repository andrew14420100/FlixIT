// @ts-nocheck
import fs from "fs";
import path from "path";

const hero = fs.readFileSync(path.join(__dirname, "HeroSection.tsx"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "hero-ambient.css"), "utf8");

test("hero telefono: copertina orizzontale intera full-bleed, fondo curvo, corpo sotto", () => {
  // Media 16/9 a tutta larghezza: la copertina con logo incorporato non
  // viene tagliata ai lati né coperta da meta/pulsanti (corpo nel flusso).
  expect(css).toMatch(/html body \.dgh \{[^}]*width: 100vw/s);
  expect(css).toMatch(/html body \.dgh__media \{[^}]*width: 100%;[^}]*aspect-ratio: 16 \/ 9;[^}]*border-radius: 0 0 30px 30px/s);
  expect(css).toMatch(/html body \.dgh__body,[^}]*position: relative/s);
  expect(css).not.toMatch(/\.dgh__media \{[^}]*aspect-ratio: 4 \/ 5/s);
  // Poster verticale solo riserva intera (contain) su sfondo sfocato.
  expect(hero).toContain("const ordered = [titledUrl, backdropUrl, fallbackBackdropUrl, posterUrl];");
  expect(css).toMatch(/\.dgh__image\.is-poster \{[^}]*object-fit: contain/s);
  expect(hero).toContain('className="dgh__fill"');
});

test("hero telefono: trailer dopo 3,5 s nello stesso riquadro e luce ambientale live", () => {
  expect(hero).toContain("const TRAILER_DELAY_MS = 3500;");
  expect(hero).toContain('data-testid="mobile-hero-trailer"');
  expect(hero).toContain("playing={videoShouldPlay}");
  expect(hero).toContain("opacity: videoActive ? 1 : 0");
  expect(hero).toContain('<HeroAmbient variant="mobile" active={videoActive}');
  expect(css).toMatch(/\.dg-ambient--mobile\.is-live \.dg-ambient__blob \{ opacity: \.66; \}/);
});
