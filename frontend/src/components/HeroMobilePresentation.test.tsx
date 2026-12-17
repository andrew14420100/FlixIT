// @ts-nocheck
import fs from "fs";
import path from "path";

const hero = fs.readFileSync(path.join(__dirname, "HeroSection.tsx"), "utf8");
const ambient = fs.readFileSync(path.join(__dirname, "HeroAmbient.tsx"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "hero-ambient.css"), "utf8");

test("hero telefono come desktop: card inset, copertina intera in alto, meta/pulsanti in basso", () => {
  // Card inset arrotondata grande e proporzionata (non la scatola ~1:1
  // da 362px): quasi tutta l'altezza utile tra header e barra in basso.
  expect(css).toMatch(/html body \.dgh \{ padding: 8px 10px 20px; \}/);
  expect(css).toMatch(/html body \.dgh__card,\s*html body \.dgh__card\.is-titled \{[^}]*height: min\(600px, calc\(100svh - var\(--dgm-header, 60px\) - var\(--dgm-nav, 76px\) - 6px\)\);[^}]*border-radius: 30px/s);
  // Copertina 16/9 intera in alto con contain: logo incorporato mai
  // tagliato; poster verticale solo riserva intera su sfondo sfocato.
  expect(css).toMatch(/html body \.dgh__image,\s*html body \.dgh__card\.is-titled \.dgh__image \{[^}]*aspect-ratio: 16 \/ 9;[^}]*object-fit: contain/s);
  expect(css).toMatch(/html body \.dgh__image\.is-poster \{[^}]*object-fit: contain/s);
  expect(hero).toContain("const ordered = [titledUrl, backdropUrl, fallbackBackdropUrl, posterUrl];");
  expect(hero).toContain('className="dgh__fill"');
  // Meta/pulsanti in basso a sinistra come desktop, proporzionati,
  // mai sopra il logo; niente badge sopra la copertina.
  expect(css).toMatch(/html body \.dgh__body,\s*html body \.dgh__card\.is-titled \.dgh__body \{[^}]*position: absolute;[^}]*align-items: flex-start/s);
  expect(css).toMatch(/html body \.dgh__actions \{[^}]*grid-template-columns: 1\.35fr 1fr/s);
  expect(css).toMatch(/html body \.dgh__btn \{ height: 54px; \}/);
  expect(hero).not.toContain("dgh__badge");
});

test("hero telefono: copertina subito (niente nero/logo invisibile), trailer dopo 3,5 s e luce live", () => {
  // Primo candidato noto mostrato subito, come desktop: la sonda non
  // lascia più il primo stato nero in attesa del caricamento.
  expect(hero).toContain("const mobileImage = heroLayers.current || heroCandidates[0] || null;");
  expect(hero).toContain("const TRAILER_DELAY_MS = 3500;");
  expect(hero).toContain('data-testid="mobile-hero-trailer"');
  expect(hero).toContain("playing={videoShouldPlay}");
  expect(hero).toContain("opacity: videoActive ? 1 : 0");
  // Trailer nello stesso riquadro 16/9 della copertina: nessun salto.
  expect(css).toMatch(/html body \.dgh__trailer \{[^}]*width: 100%; height: auto; aspect-ratio: 16 \/ 9/s);
  // Durante il trailer il titolo testuale torna visibile (logo via).
  expect(hero).toContain("mobileTitled && !videoActive");
  expect(hero).toContain('<HeroAmbient variant="mobile" active={videoActive}');
  expect(css).toMatch(/\.dg-ambient--mobile\.is-live \.dg-ambient__blob \{ opacity: \.76; \}/);
});

test("hero desktop: sfondo LED vivo dai colori del contenuto/trailer", () => {
  // Alone sopra lo sfondo home e dietro la card (wrap isolato).
  expect(css).toMatch(/\.dg-hero-wrap \{ position: relative; isolation: isolate; \}/);
  expect(css).toMatch(/\.dg-hero-wrap > \.dg-ambient \{ z-index: 0; \}/);
  expect(css).toMatch(/html body \.dg-hero-wrap > \.dg-ambient:not\(\.dg-ambient--mobile\) \{[^}]*inset: -96px -64px -124px;[^}]*mix-blend-mode: screen/s);
  expect(css).toMatch(/\.dg-ambient:not\(\.dg-ambient--mobile\)\.is-live \.dg-ambient__blob \{ opacity: \.86; \}/);
  // Movimento sempre attivo: deriva lenta da live, più viva con
  // trailer YouTube (non campionabile) in riproduzione.
  expect(css).toMatch(/\.dg-ambient \.dg-ambient__blob \{\s*animation: dg-ambient-drift 8s/s);
  expect(css).toMatch(/\.dg-ambient\.is-active:not\(\.is-live\) \.dg-ambient__blob \{ animation-duration: 5\.5s; \}/);
  expect(css).toMatch(/\.dg-ambient\.is-live \.dg-ambient__blob \{ animation-duration: 11s; \}/);
  // Colori dal contenuto mostrato e campionamento trailer fluido.
  expect(hero).toContain("<HeroAmbient active={videoActive} fallbackImage={displayBackdrop} />");
  expect(ambient).toContain("const SAMPLE_MS = 350;");
  expect(ambient).toContain("blendColors(current, sampled)");
  expect(ambient).toContain("sampleSrc(fallbackImage)");
  // Copertina/trailer interi anche desktop: contain, logo non tagliato.
  expect(css).toMatch(/\[data-testid="hero-backdrop"\],\s*html body \[data-testid="home-page"\] \[data-testid="hero-section"\]\.netflix-home-billboard \.netflix-home-video-layer video,[^}]*object-fit: contain !important/s);
});

test("hero desktop grande: quasi full viewport, niente vincolo 16:9 sull'altezza", () => {
  // Il vincolo che la rimpiccioliva non deve tornare in nessun blocco.
  expect(css).not.toContain("(100svh - 120px) * 16 / 9");
  expect(css).toMatch(/\.dg-hero-wrap \{\s*width: min\(calc\(100vw - clamp\(40px, 4\.5vw, 88px\)\), 2440px\);/s);
  expect(css).toMatch(/hero-section"\]\.netflix-home-billboard \{[^}]*width: 100% !important;[^}]*height: clamp\(460px, calc\(100svh - 96px\), 940px\) !important;[^}]*aspect-ratio: auto !important/s);
  // Copertina intera sopra la stessa immagine sfocata (niente bande vuote,
  // logo incorporato mai tagliato) e trailer senza zoom scale(1.10).
  expect(hero).toContain('className="dg-hero-fill"');
  expect(css).toMatch(/\.dg-hero-fill \{[^}]*object-fit: cover !important;[^}]*filter: blur\(34px\)/s);
  expect(css).toMatch(/\.netflix-home-video-layer video,[^}]*object-fit: contain !important;[^}]*transform: none !important/s);
});
