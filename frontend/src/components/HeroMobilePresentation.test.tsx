// @ts-nocheck
import fs from "fs";
import path from "path";

const hero = fs.readFileSync(path.join(__dirname, "HeroSection.tsx"), "utf8");
const ambient = fs.readFileSync(path.join(__dirname, "HeroAmbient.tsx"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "hero-ambient.css"), "utf8");
const heroData = fs.readFileSync(path.join(__dirname, "../hooks/useHeroData.ts"), "utf8");

test("hero telefono come desktop: card inset, copertina cover a tutto spazio, meta/pulsanti in basso", () => {
  // Blocco finale v2.48.10: è quello che vince in cascata, quindi le
  // asserzioni geometriche si fanno su di lui, non sui blocchi storici.
  const finalCss = css.slice(css.lastIndexOf("Telefono (v2.48.10)"));
  expect(finalCss.length).toBeGreaterThan(0);
  // Card inset arrotondata grande e proporzionata: niente metà vuota.
  expect(finalCss).toMatch(/html body \.dgh \{ padding: 8px 10px 20px; \}/);
  expect(finalCss).toMatch(/html body \.dgh__card,\s*html body \.dgh__card\.is-titled \{[^}]*height: min\(540px, 146vw, calc\(100svh - var\(--dgm-header, 60px\) - var\(--dgm-nav, 76px\) - 6px\)\);[^}]*border-radius: 30px/s);
  // Copertina a tutto riquadro in cover (non più fascia 16/9 in alto
  // con vuoto grigio sotto); titolata ancorata al logo incorporato.
  expect(finalCss).toMatch(/html body \.dgh__image,\s*html body \.dgh__card\.is-titled \.dgh__image \{[^}]*inset: 0; z-index: 1;[^}]*width: 100%; height: 100%;[^}]*object-fit: cover/s);
  expect(finalCss).toMatch(/html body \.dgh__card\.is-titled \.dgh__image \{\s*object-position: 84% 36%;/s);
  expect(finalCss).toMatch(/html body \.dgh__image\.is-poster \{[^}]*height: 100%;[^}]*object-fit: cover/s);
  expect(finalCss).not.toContain("aspect-ratio: 16 / 9");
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
  // Trailer nello stesso riquadro pieno della copertina, cover:
  // nessun salto e nessuna banda vuota quando parte.
  const finalCss = css.slice(css.lastIndexOf("Telefono (v2.48.10)"));
  expect(finalCss).toMatch(/html body \.dgh__trailer \{[^}]*inset: 0; z-index: 2;[^}]*width: 100%; height: 100%;[^}]*aspect-ratio: auto/s);
  expect(finalCss).toMatch(/html body \.dgh__trailer video,\s*html body \.dgh__trailer iframe \{[^}]*object-fit: cover/s);
  // Meta/pulsanti sopra l'immagine in basso, velo solo inferiore.
  expect(finalCss).toMatch(/html body \.dgh__body,\s*html body \.dgh__card\.is-titled \.dgh__body \{[^}]*position: absolute;[^}]*bottom: 0; z-index: 4/s);
  expect(finalCss).toMatch(/html body \.dgh__shade \{[^}]*z-index: 3;[^}]*linear-gradient\(0deg/s);
  // Durante il trailer il titolo testuale torna visibile (logo via).
  expect(hero).toContain("mobileTitled && !videoActive");
  expect(hero).toContain('<HeroAmbient variant="mobile" active={videoActive}');
  expect(finalCss).toMatch(/\.dg-ambient--mobile\.is-live \.dg-ambient__blob \{ opacity: \.82; \}/);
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

test("hero logo ufficiale: asset visibile mobile/desktop, testo solo senza logo", () => {
  // Causa v2.49.2: logo_path veniva raccolto ma mai renderizzato.
  expect(hero).toContain('data-testid="mobile-hero-logo"');
  expect(hero).toContain('data-testid="hero-logo"');
  expect(hero).toContain('className="dgh__logo"');
  expect(hero).toContain('className="netflix-home-logo"');
  expect(hero).toContain("heroArtworkUrl(value, \"w500\")");
  // Sorgenti reali: assets hero TMDB, artwork ufficiale e media-assets
  // quando la Hero di riserva non ha assets inline.
  expect(hero).toContain("inlineAssets?.logo_path");
  expect(hero).toContain("automaticAssets?.logo_path");
  expect(hero).toContain("mediaAssets?.logo_path");
  expect(hero).toContain("`/api/public/media-assets/${typeSlug}/${featuredId}`");
  // Copertina titolata visibile = logo incorporato, niente doppione;
  // trailer attivo la copre, quindi torna l'asset logo, non il nome normale.
  expect(hero).toContain("mobileTitled && !videoActive");
  expect(hero).toContain("heroTitled && !videoActive");
  expect(hero).toContain(") : logoUrl ? (");
  expect(hero).toContain('data-testid="mobile-hero-title-fallback"');
  expect(hero).toContain('data-testid="hero-title-fallback"');
  // Logo rotto: candidato successivo o fallback testuale, mai immagine rotta.
  expect(hero).toContain("handleLogoError(logoUrl)");
  expect(hero).toContain("failedLogoUrls.includes(url)");
  // Dimensioni contenute e visibili in entrambi i layout, senza toccare
  // geometria piena di copertina/trailer già coperta dai test sopra.
  expect(css).toContain("v2.49.2 — logo ufficiale Hero come asset reale");
  expect(css).toMatch(/html body \.dgh__logo \{[^}]*display: block;[^}]*max-width: min\(72vw, 300px\);[^}]*max-height: 112px;[^}]*object-fit: contain/s);
  expect(css).toMatch(/\[data-testid="hero-logo"\]\.netflix-home-logo \{[^}]*display: block !important;[^}]*max-width: min\(34vw, 560px\) !important;[^}]*max-height: clamp\(120px, 22vh, 225px\) !important;[^}]*object-fit: contain !important/s);
});

test("hero Endgame v2.49.3: titolo riga non diventa customTitle e copertina titolata riconosciuta", () => {
  expect(heroData).toContain("customTitle: null");
  expect(heroData).toContain("titled_backdrop_path:");
  expect(hero).not.toContain("if (heroSettings?.customTitle) return []");
  expect(hero).toContain("sameArtwork(mobileImage, titledUrl)");
  expect(hero).toContain("sameArtwork(displayBackdrop, titledUrl)");
  expect(hero).toContain("enabled: !skipQueries,");
});
