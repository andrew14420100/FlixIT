// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";
import Box from "@mui/material/Box";
import { Wordmark } from "src/components/Logo";
import { openWelcome } from "src/components/WelcomeDialog";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
import MovieCreationOutlinedIcon from "@mui/icons-material/MovieCreationOutlined";
import LiveTvOutlinedIcon from "@mui/icons-material/LiveTvOutlined";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import LocalMoviesOutlinedIcon from "@mui/icons-material/LocalMoviesOutlined";
import CategoryOutlinedIcon from "@mui/icons-material/CategoryOutlined";
import BookmarkBorderRoundedIcon from "@mui/icons-material/BookmarkBorderRounded";
import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";

const MOBILE_QUERY = "(max-width:899px)";

function isActivePath(pathname: string, path: string) {
  if (path === "/" || path === "/browse") return pathname === "/" || pathname === "/browse";
  return pathname === path || pathname.startsWith(`${path}/`);
}

function shouldMarkCards(pathname: string) {
  if (pathname.startsWith("/watch")) return false;
  if (/^\/(?:detail|browse)\/(?:movie|tv)\/\d+(?:\/|$)/i.test(pathname)) return false;
  if (pathname.startsWith("/account")) return false;
  if (pathname.startsWith("/premium")) return false;
  return true;
}

function markMobileCards(scope: ParentNode = document) {
  const visit = (selector: string, callback: (node: HTMLElement) => void) => {
    const root = scope as HTMLElement;
    if (root?.matches?.(selector)) callback(root);
    scope.querySelectorAll?.<HTMLElement>(selector).forEach(callback);
  };

  visit(".netflix-standard-card-root", (node) => {
    if (node.classList.contains("flixit-mobile-poster")) return;
    node.classList.add("flixit-mobile-poster");
    const img = node.querySelector<HTMLImageElement>("img");
    if (img) {
      img.loading = "lazy";
      img.decoding = "async";
    }
  });

  visit('[data-testid^="horizontal-card-"]', (node) => {
    if (node.classList.contains("flixit-mobile-list-poster")) return;
    node.classList.add("flixit-mobile-list-poster");
    const img = node.querySelector<HTMLImageElement>("img");
    if (img) {
      img.loading = "lazy";
      img.decoding = "async";
    }
  });
}

const LEGACY_MOBILE_DRAWER = false;

export default function MobileSCExperience() {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const location = useLocation();
  const navigate = useNavigate();
  const isWatch = location.pathname.startsWith("/watch");
  const isHome = location.pathname === "/" || location.pathname === "/browse";
  const cardMarkingEnabled = shouldMarkCards(location.pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (!isMobile) {
      root.classList.remove("flixit-mobile-sc", "flixit-home-reference");
      return;
    }
    root.classList.add("flixit-mobile-sc");
    root.classList.toggle("flixit-home-reference", isHome);
    return () => root.classList.remove("flixit-mobile-sc", "flixit-home-reference");
  }, [isMobile, isHome]);

  useEffect(() => {
    if (!isMobile) return;
    ([] as string[]).forEach((href) => {
      if (document.head.querySelector(`link[data-flixit-preconnect="${href}"]`)) return;
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = href;
      link.crossOrigin = "anonymous";
      link.dataset.flixitPreconnect = href;
      document.head.appendChild(link);
    });
  }, [isMobile]);

  useEffect(() => {
    // Home cards now carry flixit-mobile-poster directly from React, so the
    // busiest page no longer needs a root-wide MutationObserver just to add a
    // presentation class. Keep the compatibility scanner for secondary pages.
    if (!isMobile || !cardMarkingEnabled || isHome) return;
    let raf = 0;
    const pending = new Set<ParentNode>();
    const flush = () => {
      raf = 0;
      const scopes = Array.from(pending);
      pending.clear();
      (scopes.length ? scopes : [document]).forEach(markMobileCards);
    };
    const schedule = (scope: ParentNode = document) => {
      pending.add(scope);
      if (!raf) raf = requestAnimationFrame(flush);
    };

    schedule(document);
    const observer = new MutationObserver((records) => {
      records.forEach((record) => {
        record.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) schedule(node as HTMLElement);
        });
      });
    });
    const appRoot = document.getElementById("root") || document.body;
    observer.observe(appRoot, { subtree: true, childList: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      pending.clear();
    };
  }, [isMobile, cardMarkingEnabled, isHome, location.pathname]);

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  const drawerItems = useMemo(
    () => [
      { label: "Home", path: "/", icon: HomeRoundedIcon },
      { label: "Serie TV", path: "/serie", icon: LiveTvOutlinedIcon },
      { label: "Film", path: "/film", icon: GridViewRoundedIcon },
      { label: "Catalogo", path: "/archivio", icon: CategoryOutlinedIcon },
      { label: "Prime Visioni", path: "/p/prime-visioni", icon: LocalMoviesOutlinedIcon },
      { label: "Cinema d'Autore", path: "/p/cinema-d-autore", icon: MovieCreationOutlinedIcon },
      { label: "La mia lista", path: "/my-list", icon: BookmarkBorderRoundedIcon },
      { label: "Guida al sito", path: "__guide__", icon: MenuBookRoundedIcon },
      { label: "Account", path: "/account", icon: AccountCircleOutlinedIcon },
    ],
    []
  );

  // Un solo menu sul telefono: quello dell'intestazione (pulsante a sinistra).
  // Questo vecchio pulsante fisso creava un secondo «hamburger» sovrapposto.
  if (!isMobile || isWatch || isHome || !LEGACY_MOBILE_DRAWER) return null;

  return (
    <>
      <Box
        component="button"
        type="button"
        className="flixit-sc-navbar-toggler"
        aria-label="Apri menu"
        onClick={() => setDrawerOpen(true)}
      >
        <MenuRoundedIcon />
      </Box>

      {drawerOpen && (
        <Box className="flixit-mobile-menu-backdrop" onClick={() => setDrawerOpen(false)}>
          <Box
            className="flixit-mobile-menu-panel"
            onClick={(event) => event.stopPropagation()}
            data-testid="mobile-navigation-drawer"
          >
            <Box className="flixit-mobile-menu-head">
              <Box className="dg-mobile-menu-logo" sx={{ display: "flex", alignItems: "center" }}><Wordmark height={26} testId="mobile-menu-logo" /></Box>
              <Box component="button" type="button" aria-label="Chiudi menu" onClick={() => setDrawerOpen(false)}>
                <CloseRoundedIcon />
              </Box>
            </Box>

            <Box className="flixit-mobile-menu-list">
              {drawerItems.map(({ label, path, icon: Icon }) => (
                <Box
                  key={label}
                  component="button"
                  type="button"
                  onClick={() => { setDrawerOpen(false); if (path === "__guide__") openWelcome(); else navigate(path); }}
                  className={isActivePath(location.pathname, path) ? "is-active" : ""}
                >
                  <Icon />
                  <span>{label}</span>
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      )}
    </>
  );
}
