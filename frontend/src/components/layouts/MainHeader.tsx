// @ts-nocheck
import * as React from "react";
import { useNavigate, useLocation } from "react-router-dom";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Toolbar from "@mui/material/Toolbar";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuIcon from "@mui/icons-material/Menu";
import Avatar from "@mui/material/Avatar";
import MenuItem from "@mui/material/MenuItem";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import useOffSetTop from "src/hooks/useOffSetTop";
import { APP_BAR_HEIGHT } from "src/constant";
import Logo from "../Logo";
import SearchBox from "../SearchBox";
import { useAuthModal } from "src/store/authModal";
import ProfileMenu from "./ProfileMenu";
import NotificationsBell from "./NotificationsBell";
import { useNotifications } from "src/hooks/useNotifications";
import { avatarSrc } from "src/config/avatars";
import Popover from "@mui/material/Popover";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import { logoutEverywhere } from "src/utils/device";
import { activeNavIndex, isHeroRoute, mobileNavItems } from "./navActive";
import "./liquid-header.css";

const API_URL = "";
const MENU_CACHE_KEY = "flixit_public_menu_v6_senza_film_serie";
const USER_CACHE_KEY = "flixit_current_user_v1";
const MENU_CACHE_MS = 30 * 60 * 1000;
const ME_MEMO_MS = 60 * 1000;

// Gerarchia menu: Home, Catalogo, Richiedi, Premium. Film e Serie TV non
// sono più voci di menu (le pagine /film e /serie-tv restano raggiungibili).
const NAV_ITEMS = [
  { id: "home", name: "Home", path: "/" },
  { id: "catalogo", name: "Catalogo", path: "/archivio" },
  { id: "richiedi", name: "Richiedi un titolo", path: "/richiedi-un-titolo" },
  { id: "premium", name: "Premium", path: "/premium" },
];
const NAV_ORDER = ["/", "/archivio", "/richiedi-un-titolo", "/premium"];
const isPremiumPath = (p) => (p || "").startsWith("/p/");

function normalizeMenuItems(items) {
  const normalized = (Array.isArray(items) ? items : [])
    .map((item) => {
      const id = String(item?.id || "").toLowerCase();
      const name = String(item?.name || item?.label || "").trim().toLowerCase();
      const path = String(item?.path || item?.link || "").trim().toLowerCase();

      // La home è la radice del sito: i vecchi link "/browse" diventano "/".
      if (path === "/browse" || path === "/browse/") {
        return { ...item, path: "/", link: "/" };
      }

      if (
        id === "prime-visioni" || id === "cinema-d-autore" ||
        name === "prime visioni" || name === "cinema d'autore" ||
        path === "/p/prime-visioni" || path === "/p/cinema-d-autore"
      ) {
        return null;
      }

      // Film/Serie TV fuori dal menu anche se arrivano da API o da una
      // cache vecchia: si filtrano qui, lato client, in ogni superficie
      // (header desktop, burger, barra in basso via headerMenuItems).
      if (
        id === "film" || id === "cinema" || id === "serie" || id === "serie-tv" ||
        name === "film" || name === "cinema" || name === "serie" || name === "serie tv" ||
        path === "/film" || path === "/cinema" || path === "/serie" || path === "/serie-tv" ||
        path === "/browse/genre/movie" || path === "/browse/genre/tv"
      ) {
        return null;
      }
      if (id === "catalogo" || name === "catalogo" || path === "/archivio") {
        return { ...item, id: "catalogo", name: "Catalogo", label: "Catalogo", path: "/archivio", link: "/archivio" };
      }
      if (id === "premium" || name === "premium" || path === "/premium") {
        return { ...item, id: "premium", name: "Premium", label: "Premium", path: "/premium", link: "/premium" };
      }
      if (id === "richiedi" || id === "richiedi-un-titolo" || name === "richiedi un titolo" || path === "/richiedi-un-titolo") {
        return { ...item, id: "richiedi", name: "Richiedi un titolo", label: "Richiedi un titolo", path: "/richiedi-un-titolo", link: "/richiedi-un-titolo" };
      }
      return item;
    })
    .filter(Boolean);

  const ensure = (path, item) => {
    if (!normalized.some((entry) => String(entry?.path || entry?.link || "").toLowerCase() === path)) normalized.push(item);
  };
  ensure("/", { id: "home", name: "Home", label: "Home", path: "/", link: "/", active: true, visible: true });
  ensure("/archivio", { id: "catalogo", name: "Catalogo", label: "Catalogo", path: "/archivio", link: "/archivio", active: true, visible: true });

  const hasPremium = normalized.some((item) => String(item?.path || item?.link || "").toLowerCase() === "/premium");
  if (!hasPremium) {
    const catalogIndex = normalized.findIndex((item) => String(item?.id || "").toLowerCase() === "catalogo");
    const premiumItem = { id: "premium", name: "Premium", label: "Premium", path: "/premium", link: "/premium", active: true, visible: true };
    if (catalogIndex >= 0) normalized.splice(catalogIndex, 0, premiumItem);
    else normalized.push(premiumItem);
  }

  // «Richiedi un titolo» è sempre nel menu principale (desktop, burger mobile
  // e barra in basso scorrevole), anche se il menu salvato/API non la contiene.
  const hasRichiedi = normalized.some((item) => String(item?.path || item?.link || "").toLowerCase() === "/richiedi-un-titolo");
  if (!hasRichiedi) {
    normalized.push({ id: "richiedi", name: "Richiedi un titolo", label: "Richiedi un titolo", path: "/richiedi-un-titolo", link: "/richiedi-un-titolo", active: true, visible: true });
  }

  // Ordine gerarchico sempre: Home, Catalogo, Richiedi, Premium; eventuali
  // voci extra (admin/account/piattaforme) dopo, nel loro ordine originale.
  const rank = (item) => {
    const index = NAV_ORDER.indexOf(String(item?.path || item?.link || "").toLowerCase());
    return index >= 0 ? index : NAV_ORDER.length;
  };
  return normalized
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map(({ item }) => item);
}

let menuMemo: { at: number; promise: Promise<any> } | null = null;
let meMemo: { token: string; at: number; promise: Promise<any> } | null = null;

function tokenMarker(token) {
  const value = String(token || "");
  return value ? value.slice(-16) : "";
}

function readCachedUser() {
  if (typeof window === "undefined") return null;
  try {
    const token = localStorage.getItem("user_token");
    if (!token) return null;
    const cached = JSON.parse(localStorage.getItem(USER_CACHE_KEY) || "null");
    if (!cached?.user || cached?.tokenMarker !== tokenMarker(token)) return null;
    return cached.user;
  } catch {
    return null;
  }
}

function persistCachedUser(token, user) {
  if (!token || !user) return;
  try {
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify({
      tokenMarker: tokenMarker(token),
      savedAt: Date.now(),
      user,
    }));
  } catch {}
}

function readMenuCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) || "null");
    if (!cached?.savedAt || !Array.isArray(cached?.items) || !cached.items.length) return null;
    return { ...cached, items: normalizeMenuItems(cached.items) };
  } catch {
    return null;
  }
}

/** Voci del menu (le stesse dell'intestazione su computer), per la barra in basso del telefono. */
export function headerMenuItems() {
  const items = readMenuCache()?.items || NAV_ITEMS;
  return items.filter((item) => item.active !== false && item.visible !== false);
}

function persistMenu(items) {
  try {
    localStorage.setItem(MENU_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: normalizeMenuItems(items) }));
  } catch {}
}

function fetchMenuShared() {
  const now = Date.now();
  if (menuMemo && now - menuMemo.at < MENU_CACHE_MS) return menuMemo.promise;
  const promise = fetch(`${API_URL}/api/public/menu`, { headers: { Accept: "application/json" } })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (!data) return data;
      const items = normalizeMenuItems(data?.items);
      if (items?.length) persistMenu(items);
      return { ...data, items };
    })
    .catch(() => null);
  menuMemo = { at: now, promise };
  return promise;
}

function fetchMeShared(token: string, force = false) {
  const now = Date.now();
  if (!force && meMemo?.token === token && now - meMemo.at < ME_MEMO_MS) return meMemo.promise;
  const promise = fetch(`${API_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const data = await response.json().catch(() => null);
      if (data) persistCachedUser(token, data);
      return data;
    })
    .catch(() => null);
  meMemo = { token, at: now, promise };
  return promise;
}

const BOOT_USER = readCachedUser();
if (typeof window !== "undefined" && typeof Image !== "undefined") {
  try {
    const bootAvatar = new Image();
    bootAvatar.fetchPriority = "high";
    bootAvatar.decoding = "async";
    bootAvatar.src = avatarSrc(BOOT_USER?.profileImage || null);
  } catch {}
}

const SPRING_READY_DELAY = 60;

const MainHeader = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isOffset = useOffSetTop(24);
  const [menuItems] = React.useState(() => readMenuCache()?.items || NAV_ITEMS);
  const [anchorElNav, setAnchorElNav] = React.useState(null);
  const [anchorElUser, setAnchorElUser] = React.useState(null);
  const [userInfo, setUserInfo] = React.useState(() => BOOT_USER || readCachedUser());
  const navRef = React.useRef(null);
  const linkRefs = React.useRef({});
  const [ind, setInd] = React.useState({ x: 0, w: 0, on: false, ready: false });

  React.useEffect(() => {
    let cancelled = false;
    let idleId: any = null;
    let timer = 0;
    const cached = readMenuCache();

    // Menu changes are refreshed only for the next render. Never mutate the
    // visible header after first paint and create the impression that it loads.
    const refreshMenu = () => { void fetchMenuShared(); };
    const cacheIsFresh = cached?.savedAt && Date.now() - Number(cached.savedAt) < MENU_CACHE_MS;
    if (!cacheIsFresh) {
      if ("requestIdleCallback" in window) {
        idleId = (window as any).requestIdleCallback(refreshMenu, { timeout: 2200 });
      } else {
        timer = window.setTimeout(refreshMenu, 900);
      }
    }

    const loadMe = (force = false) => {
      const token = localStorage.getItem("user_token");
      if (!token) return;
      fetchMeShared(token, force === true).then((data) => {
        if (!cancelled && data) setUserInfo(data);
      });
    };
    loadMe();
    // Cambio nome/icona da Account o onboarding: header aggiornato subito.
    const onAuthChanged = () => loadMe(true);
    window.addEventListener("flixit-auth-changed", onAuthChanged);

    return () => {
      cancelled = true;
      window.removeEventListener("flixit-auth-changed", onAuthChanged);
      if (timer) window.clearTimeout(timer);
      if (idleId != null && "cancelIdleCallback" in window) {
        (window as any).cancelIdleCallback(idleId);
      }
    };
  }, []);

  const isLoggedIn = !!localStorage.getItem("user_token");
  const openAuthModal = useAuthModal((s) => s.openModal);
  const notifications = useNotifications();
  const visibleMenuItems = menuItems.filter(i => i.active !== false && i.visible !== false);
  const avatarImage = avatarSrc(isLoggedIn ? userInfo?.profileImage : null);
  const locked = (item) => isPremiumPath(item.path) && !(userInfo?.is_premium);
  // Una sola voce attiva su ogni route (schede, piattaforme e /p/... incluse):
  // stessa regola della barra in basso mobile, vedi navActive.ts.
  const activeIndex = activeNavIndex(visibleMenuItems, location.pathname);
  const activeItem = activeIndex >= 0 ? visibleMenuItems[activeIndex] : null;
  const activeId = activeItem ? activeItem.id : null;
  // Burger (telefono): stesso ordine compatto della barra in basso, così
  // «Richiedi un titolo» è tra le voci principali senza scorrere.
  const burgerItems = mobileNavItems(visibleMenuItems);
  // Trasparente solo in cima a una hero: allo scroll (o sulle pagine senza
  // hero) l'header prende un fondo scuro sfocato a tutta larghezza, così
  // locandine e badge non gli scorrono sotto in trasparenza.
  const isSolid = isOffset || !isHeroRoute(location.pathname);

  // Pillola bianca che scivola sotto la voce attiva (stile segmented control iOS).
  const measure = React.useCallback(() => {
    const el = activeId ? linkRefs.current[activeId] : null;
    if (!el || !el.offsetWidth) {
      setInd((prev) => (prev.on ? { ...prev, on: false } : prev));
      return;
    }
    const x = el.offsetLeft;
    const w = el.offsetWidth;
    setInd((prev) => (prev.on && prev.x === x && prev.w === w ? prev : { ...prev, x, w, on: true }));
  }, [activeId]);

  React.useLayoutEffect(() => { measure(); }, [measure, isOffset, visibleMenuItems.length]);

  React.useEffect(() => {
    const nav = navRef.current;
    let ro = null;
    if (nav && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => measure());
      ro.observe(nav);
    }
    if (document.fonts?.ready) document.fonts.ready.then(() => measure()).catch(() => {});
    window.addEventListener("resize", measure);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  React.useEffect(() => {
    if (!ind.on || ind.ready) return undefined;
    const t = window.setTimeout(() => setInd((prev) => ({ ...prev, ready: true })), SPRING_READY_DELAY);
    return () => window.clearTimeout(t);
  }, [ind.on, ind.ready]);

  const go = (item) => (event) => {
    const p = item.path || item.link || "/";
    if (p.startsWith("http") || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    setAnchorElNav(null);
    navigate(p);
  };

  return (
    <header data-testid="main-header" data-solid={isSolid ? "true" : "false"} className={"lh" + (isOffset ? " is-compact" : "") + (isSolid ? " is-solid" : "")} style={{ height: APP_BAR_HEIGHT }}>
      <div className="lh-fade" aria-hidden="true" />

      <div className="lh-left">
        <button
          type="button"
          className="lh-island lh-burger"
          onClick={(e) => setAnchorElNav(e.currentTarget)}
          aria-label="Apri il menu delle sezioni"
          aria-haspopup="menu"
          aria-expanded={Boolean(anchorElNav)}
          data-testid="header-burger"
        >
          <MenuRoundedIcon />
        </button>
        <div className="lh-island lh-logo">
          <Logo variant="header" sx={{ m: 0 }} />
        </div>
      </div>

      <Popover
        open={Boolean(anchorElNav)}
        anchorEl={anchorElNav}
        onClose={() => setAnchorElNav(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        transitionDuration={{ enter: 0, exit: 280 }}
        TransitionProps={{ onEnter: (node) => node?.classList?.remove("lh-pop--out"), onExit: (node) => node?.classList?.add("lh-pop--out") }}
        PaperProps={{ className: "lh-pop lh-navpop", "data-testid": "header-nav-menu" }}
      >
        {burgerItems.map((item, index) => {
          const active = item === activeItem || (activeId != null && item.id === activeId);
          return (
            <a
              key={item.id}
              href={item.path || item.link || "/"}
              data-testid={"burger-" + item.id}
              className={"lh-navpop__item lh-mi" + (active ? " is-active" : "")
                + ((item.path || item.link) === "/richiedi-un-titolo" ? " is-richiedi" : "")}
              style={{ animationDelay: index * 0.04 + "s" }}
              aria-current={active ? "page" : undefined}
              onClick={go(item)}
            >
              <span>{item.name || item.label}</span>
              {locked(item) ? <LockRoundedIcon className="lh-nav__lock" /> : null}
            </a>
          );
        })}
      </Popover>

      <nav className="lh-island lh-nav" ref={navRef} aria-label="Sezioni">
        <span
          className={"lh-nav__ind" + (ind.on ? " is-on" : "") + (ind.ready ? "" : " is-instant")}
          style={{ transform: "translateX(" + ind.x + "px)", width: ind.w }}
          aria-hidden="true"
        />
        {visibleMenuItems.map((item, index) => {
          const active = index === activeIndex;
          const href = item.path || item.link || "/";
          return (
            <a
              key={item.id}
              ref={(el) => { linkRefs.current[item.id] = el; }}
              href={href}
              {...(String(href).startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className={"lh-nav__link" + (active ? " is-active" : "")}
              aria-current={active ? "page" : undefined}
              data-testid={"nav-" + (item.name || "").toLowerCase().replace(/\s+/g, "-")}
              onClick={go(item)}
            >
              {item.name || item.label}
              {locked(item) ? <LockRoundedIcon data-testid={"nav-lock-" + item.id} className="lh-nav__lock" /> : null}
            </a>
          );
        })}
      </nav>

      <div className="lh-right">
        <div className="lh-searchwrap"><SearchBox /></div>

        {!isLoggedIn && (
          <button type="button" className="lh-login" onClick={() => openAuthModal("login")} data-testid="header-login-button">
            Accedi
          </button>
        )}

        {isLoggedIn && <div className="lh-bellwrap"><NotificationsBell notifications={notifications} /></div>}

        {isLoggedIn && (
          <button
            type="button"
            className={"lh-avatar" + (anchorElUser ? " is-open" : "")}
            onClick={(e) => setAnchorElUser(e.currentTarget)}
            aria-label={"Account di " + (userInfo?.name || "utente")}
            aria-haspopup="menu"
            aria-expanded={Boolean(anchorElUser)}
            data-testid="avatar-menu-button"
          >
            <img src={avatarImage} alt="" data-testid="header-avatar" loading="eager" fetchpriority="high" decoding="sync" />
          </button>
        )}

        {isLoggedIn && (
          <ProfileMenu
            anchorEl={anchorElUser}
            onClose={() => setAnchorElUser(null)}
            user={userInfo}
            avatarImage={avatarImage}
            onNavigate={(to) => { setAnchorElUser(null); navigate(to); }}
            onLogout={async () => {
              setAnchorElUser(null);
              await logoutEverywhere();
              localStorage.removeItem(USER_CACHE_KEY);
              window.location.reload();
            }}
          />
        )}
      </div>
    </header>
  );
};

export default MainHeader;
