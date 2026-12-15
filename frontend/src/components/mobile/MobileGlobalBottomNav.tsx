// @ts-nocheck
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { headerMenuItems } from "src/components/layouts/MainHeader";
import { activeNavIndex } from "src/components/layouts/navActive";
import { useLocation, useNavigate } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";

const MOBILE_QUERY = "(max-width:899px)";
const prefetched = new Set<string>();

function prefetchPath(path: string) {
  if (!path || path === "__search__" || prefetched.has(path)) return;
  prefetched.add(path);
  const run = () => {
    if (path === "/") import("src/pages/HomePage").catch(() => prefetched.delete(path));
    else if (path === "/film") import("src/pages/FilmPage").catch(() => prefetched.delete(path));
    else if (path === "/serie-tv") import("src/pages/SeriePage").catch(() => prefetched.delete(path));
    else if (path === "/account") import("src/pages/AccountPage").catch(() => prefetched.delete(path));
  };
  if ((window as any).requestIdleCallback) {
    (window as any).requestIdleCallback(run, { timeout: 900 });
  } else {
    window.setTimeout(run, 0);
  }
}

export default function MobileGlobalBottomNav() {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const location = useLocation();
  const navigate = useNavigate();
  const isWatch = location.pathname.startsWith("/watch");
  const previousIndexRef = useRef(0);

  // Stesse voci del menu del sito su computer (Home, Film, Serie TV, ...).
  const items = useMemo(
    () => headerMenuItems().map((item) => ({ label: item.name || item.label, path: item.path || item.link || "/", id: item.id })),
    []
  );
  const linkRefs = useRef<Record<string, HTMLElement | null>>({});
  const [ind, setInd] = useState({ x: 0, w: 0, on: false, ready: false });
  // Voce toccata: la pillola si sposta subito, senza aspettare il caricamento della pagina.
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("flixit-global-bottom-nav-visible", !!isMobile && !isWatch);
    return () => root.classList.remove("flixit-global-bottom-nav-visible");
  }, [isMobile, isWatch]);

  useEffect(() => {
    if (!isMobile || isWatch) return;
    const timer = window.setTimeout(() => {
      items.forEach((item) => prefetchPath(item.path));
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [isMobile, isWatch, items]);

  // Stessa regola dell'header (navActive.ts): una sola voce attiva anche su
  // scheda dettaglio, piattaforme e pagine Premium /p/...
  const activeIndex = useMemo(
    () => activeNavIndex(items, location.pathname),
    [location.pathname, items]
  );

  useEffect(() => setPendingPath(null), [location.pathname]);
  const pendingIndex = pendingPath ? items.findIndex((item) => item.path === pendingPath) : -1;
  const shownIndex = pendingIndex >= 0 ? pendingIndex : activeIndex;

  const measure = useCallback(() => {
    const item = shownIndex >= 0 ? items[shownIndex] : null;
    const el = item ? linkRefs.current[item.label] : null;
    if (!el || !el.offsetWidth) {
      setInd((prev) => (prev.on ? { ...prev, on: false } : prev));
      return;
    }
    const x = el.offsetLeft;
    const w = el.offsetWidth;
    setInd((prev) => (prev.on && prev.x === x && prev.w === w ? prev : { ...prev, x, w, on: true }));
  }, [shownIndex, items]);

  useLayoutEffect(() => { measure(); }, [measure, isMobile]);

  // Se le voci non entrano tutte, la barra scorre da sola fino a quella attiva
  // (solo la barra, mai la pagina).
  useEffect(() => {
    const bar = barRef.current;
    const item = shownIndex >= 0 ? items[shownIndex] : null;
    const el = item ? linkRefs.current[item.label] : null;
    if (!bar || !el || bar.scrollWidth <= bar.clientWidth) return;
    const left = el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2;
    bar.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    const t = window.setTimeout(measure, 350);
    return () => window.clearTimeout(t);
  }, [shownIndex, items, measure, isMobile]);

  useEffect(() => {
    const bar = barRef.current;
    let ro = null;
    if (bar && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => measure());
      ro.observe(bar);
    }
    document.fonts?.ready?.then(() => measure()).catch(() => {});
    return () => ro?.disconnect();
  }, [measure, isMobile]);

  // Prima posizione senza animazione, poi movimenti morbidi.
  useEffect(() => {
    if (!ind.on || ind.ready) return undefined;
    const t = window.setTimeout(() => setInd((prev) => ({ ...prev, ready: true })), 120);
    return () => window.clearTimeout(t);
  }, [ind.on, ind.ready]);

  useEffect(() => {
    if (!isMobile || isWatch) return;
    const root = document.documentElement;
    root.classList.remove("flixit-mobile-route-pending");

    // Nessuna animazione sull'intera pagina: su iPhone creava un livello grafico
    // grande quanto tutta la pagina e la faceva chiudere.
    previousIndexRef.current = activeIndex >= 0 ? activeIndex : previousIndexRef.current;
  }, [location.pathname, activeIndex, isMobile, isWatch]);

  if (!isMobile || isWatch) return null;

  const openSearch = () => {
    window.dispatchEvent(new CustomEvent("flixit-open-search"));
    window.setTimeout(
      () => document.querySelector<HTMLInputElement>('[data-testid="search-input"]')?.focus(),
      50
    );
  };

  const navigateAnimated = (path: string) => {
    if (path === "__search__") {
      openSearch();
      return;
    }
    if (location.pathname === path) return;

    setPendingPath(path);
    prefetchPath(path);
    document.documentElement.classList.add("flixit-mobile-route-pending");
    navigate(path);
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };

  return (
    <nav className="dgb" data-testid="global-mobile-bottom-nav" aria-label="Sezioni">
      <div className="lh-island lh-nav dgb__bar" ref={barRef}>
        <span
          className={"lh-nav__ind dgb__ind" + (ind.on ? " is-on" : "") + (ind.ready ? "" : " is-instant")}
          style={{ transform: "translateX(" + ind.x + "px)", width: ind.w }}
          aria-hidden="true"
        />
        {items.map((item, index) => {
          const active = index === shownIndex;
          return (
            <a
              key={item.label}
              ref={(el) => { linkRefs.current[item.label] = el; }}
              href={item.path}
              className={"lh-nav__link" + (active ? " is-active" : "")}
              aria-current={active ? "page" : undefined}
              onPointerDown={() => prefetchPath(item.path)}
              onClick={(event) => {
                if (String(item.path).startsWith("http")) return;
                event.preventDefault();
                navigateAnimated(item.path);
              }}
            >
              {item.label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}
