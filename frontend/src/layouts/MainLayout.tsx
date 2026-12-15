// @ts-nocheck
import { lazy, Suspense, useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Box from "@mui/material/Box";
import useMediaQuery from "@mui/material/useMediaQuery";

import LazyVideoPortalContainer from "src/components/LazyVideoPortalContainer";
import PortalProvider from "src/providers/PortalProvider";
import DetailModalProvider from "src/providers/DetailModalProvider";
import { MAIN_PATH } from "src/constant";
import { Footer, MainHeader } from "src/components/layouts";
import SessionGuards from "src/components/auth/SessionGuards";
import ReleaseNotesDialog from "src/components/ReleaseNotesDialog";
import WelcomeDialog from "src/components/WelcomeDialog";
import WhereToWatchHost from "src/components/whereToWatch/WhereToWatch";
import { MyPlatformsHost } from "src/components/myPlatforms/MyPlatforms";
import MobileGlobalBottomNav from "src/components/mobile/MobileGlobalBottomNav";
import HomeHeroRuntimeFixes from "src/components/HomeHeroRuntimeFixes";
import NetflixHomeAmbientExact from "src/components/NetflixHomeAmbientExact";
import { GlobalPlayGlyphNormalizer } from "src/components/PlayGlyph";
import { recordVisit } from "src/utils/visitBeacon";
import "src/components/mobile/mobile-sc-exact.css";
import "src/components/mobile/mobile-home-reference.css";
import "src/components/mobile/mobile-home-finish.css";
import "src/components/mobile/mobile-home-polish.css";
import "src/components/site-polish.css";
import "src/components/NetflixMotionOverrides.css";
import "src/components/ScRowAxis.css";
import "src/components/ScHomeLayoutFinal.css";
import "src/components/ScHomeContentGuard.css";
import "src/components/ScHomeViewportTuning.css";
import "src/components/ScHomeScreenshotExact.css";
import "src/components/ScHoverFreeze.css";
import "src/components/NetflixHeroFinal.css";
import "src/components/NetflixHeroSelections.css";
import "src/components/LogoVisibilityRecovery.css";
import "src/components/flixit-ui.css";
import "src/styles/mobile-dg.css";

const MobileSCExperience = lazy(() => import("src/components/mobile/MobileSCExperience"));
const MobileSCExactAssets = lazy(() => import("src/components/mobile/MobileSCExactAssets"));
const MobileHomeReferenceRuntime = lazy(() => import("src/components/mobile/MobileHomeReferenceRuntime"));
const MobileHomeSectionRecovery = lazy(() => import("src/components/mobile/MobileHomeSectionRecovery"));
const WatchEpisodeAdvanceTracker = lazy(() => import("src/components/watch/WatchEpisodeAdvanceTracker"));

function isHomeRoute(pathname: string) {
  const raw = String(pathname || "/");
  const path = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  return (
    path === "/" ||
    path === "/browse" ||
    path === "/film" ||
    path === "/cinema" ||
    path === "/serie-tv" ||
    path === "/serie" ||
    path === "/browse/genre/movie" ||
    path === "/browse/genre/tv" ||
    path === "/browse/latest" ||
    path === "/browse/trending"
  );
}

function isDetailRoute(pathname: string) {
  return /^\/(?:detail|browse)\/(?:movie|tv)\/\d+(?:\/|$)/i.test(pathname);
}

export default function MainLayout() {
  const location = useLocation();
  const isMobile = useMediaQuery("(max-width:899px)");
  const isHome = isHomeRoute(location.pathname);
  const isDetail = isDetailRoute(location.pathname);
  const isWatch = location.pathname.startsWith(`/${MAIN_PATH.watch}`) || location.pathname.startsWith("/watch");
  // Footer globale ovunque tranne player e Premium /premium (ha già il suo
  // footer in PricingPage: niente doppio footer). Le pagine Premium /p/...
  // e gli esiti di pagamento /premium/... non ne hanno uno proprio.
  const showFooter = !isWatch && location.pathname.replace(/\/+$/, "") !== "/premium";

  useEffect(() => {
    window.scrollTo(0, 0);
    recordVisit(location.pathname);
  }, [location.pathname]);

  // Le classi del layout per telefono (le mette MobileSCExperience, che arriva in un pezzo separato)
  // cambiano l'ordine delle file della home: messe prima del primo disegno, la fila «I titoli del
  // momento» non scende più dopo il caricamento (spostamento del layout misurato: 0,25).
  useLayoutEffect(() => {
    // matchMedia diretto: useMediaQuery può valere false al primo disegno.
    const phone = typeof window !== "undefined" && !!window.matchMedia?.("(max-width:899px)").matches;
    if (!phone || isWatch || isDetail) return;
    const root = document.documentElement;
    root.classList.add("flixit-mobile-sc");
    root.classList.toggle("flixit-home-reference", location.pathname === "/" || location.pathname === "/browse");
  }, [isWatch, isDetail, location.pathname]);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        document.documentElement.style.setProperty("--page-w", `${document.documentElement.clientWidth}px`);
      });
    };
    update();
    window.addEventListener("resize", update, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <Box className="fx-layout" sx={{ width: "100%", minHeight: "100dvh", bgcolor: "transparent", margin: 0, padding: 0, overflowX: "hidden" }}>
      <GlobalPlayGlyphNormalizer />
      {!isWatch ? <MainHeader /> : null}
      {isHome ? <HomeHeroRuntimeFixes /> : null}
      {isHome ? <NetflixHomeAmbientExact /> : null}
      {!isWatch ? <MobileGlobalBottomNav /> : null}

      <Suspense fallback={null}>
        {isMobile && !isWatch && !isDetail ? <MobileSCExperience /> : null}
        {isMobile && !isWatch && !isDetail ? <MobileSCExactAssets /> : null}
        {isMobile && isHome ? <MobileHomeReferenceRuntime /> : null}
        {isMobile && isHome ? <MobileHomeSectionRecovery /> : null}
        {isWatch ? <WatchEpisodeAdvanceTracker /> : null}
      </Suspense>

      <SessionGuards />
      {!isWatch ? <ReleaseNotesDialog /> : null}
      {!isWatch ? <WelcomeDialog /> : null}
      {!isWatch ? <WhereToWatchHost /> : null}
      {!isWatch ? <MyPlatformsHost /> : null}
      <DetailModalProvider>
        <PortalProvider>
          <Box className="flixit-route-stage">
            <Outlet />
          </Box>
          <LazyVideoPortalContainer />
        </PortalProvider>
      </DetailModalProvider>
      {showFooter ? <Footer /> : null}
    </Box>
  );
}
