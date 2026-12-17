// @ts-nocheck
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import CircularProgress from "@mui/material/CircularProgress";
import { useCurrentUser } from "src/hooks/useCurrentUser";
import { useAuthModal } from "src/store/authModal";
import {
  EARLY_LABEL_AFTER,
  EARLY_LABEL_UNLIMITED,
  fetchDownloadOptions,
  isEarlyAccessActive,
  planEntitlements,
  requestDownload,
} from "src/utils/premiumAccess";
import "./download-button.css";

const MENU_EVENT = "dg-download-menu-open";
const SHEET_QUERY = "(max-width: 700px)";
const FALLBACK = [2160, 1440, 1080, 720].map((height) => ({
  height,
  label: height === 2160 ? "4K UHD MKV" : height === 1440 ? "2K" : `${height}p`,
  available: true,
  allowed: false,
  locked_reason:
    height === 2160
      ? "Disponibile con Unlimited Cinema"
      : height === 1440
        ? "Disponibile con Unlimited"
        : "Incluso in Pro e Unlimited",
  required_plan: height === 2160 ? "unlimited_cinema" : height === 1440 ? "unlimited" : "pro",
}));

function sizeLabel(bytes) {
  if (!bytes) return "";
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(1).replace(".", ",")} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

function qualityDescription(option) {
  if (!option.available) return option.locked_reason || "File non ancora disponibile";
  if (!option.allowed && option.locked_reason) return option.locked_reason;
  if (option.height >= 2160) return "File originale MKV · massima qualità";
  if (option.height >= 1440) return "2K · immagine molto nitida";
  if (option.height >= 1080) return "Full HD · ottima su TV e computer";
  return "HD · file più leggero";
}

function qualityStatus(option) {
  if (!option.available) return "Non disponibile";
  if (option.allowed) return "Incluso";
  if (option.required_plan === "unlimited_cinema") return "Cinema";
  if (option.required_plan === "unlimited") return "Unlimited";
  if (option.required_plan === "pro") return "Pro";
  return "Premium";
}

function viewportBox() {
  const visual = window.visualViewport;
  return {
    width: visual?.width || window.innerWidth || document.documentElement.clientWidth || 0,
    height: visual?.height || window.innerHeight || document.documentElement.clientHeight || 0,
    left: visual?.offsetLeft || 0,
    top: visual?.offsetTop || 0,
  };
}

function portalTargetFor(button) {
  const fullscreen = document.fullscreenElement;
  // Nel player a schermo intero un portal su <body> sparirebbe: il menu deve
  // vivere dentro l'elemento fullscreen, come i menu MUI del player.
  if (fullscreen && button && fullscreen.contains(button)) return fullscreen;
  return document.body;
}

function sheetBottom(variant, button) {
  const inFullscreen = Boolean(document.fullscreenElement && button && document.fullscreenElement.contains(button));
  if (variant === "player" || inFullscreen) {
    return "calc(12px + env(safe-area-inset-bottom, 0px))";
  }
  const bottomNavVisible =
    document.documentElement.classList.contains("flixit-global-bottom-nav-visible") ||
    Boolean(document.querySelector('[data-testid="global-mobile-bottom-nav"]'));
  if (bottomNavVisible) {
    return "calc(var(--dg-bottom-nav-clearance, calc(76px + env(safe-area-inset-bottom, 0px))) + 12px)";
  }
  return "calc(12px + env(safe-area-inset-bottom, 0px))";
}

function computePosition(button, variant, desiredHeight = 560) {
  const rect = button.getBoundingClientRect();
  const viewport = viewportBox();
  const sheet = window.matchMedia?.(SHEET_QUERY).matches || viewport.width <= 700;

  if (sheet) {
    return {
      sheet: true,
      placement: "sheet",
      bottom: sheetBottom(variant, button),
    };
  }

  const edge = 12;
  const gap = 10;
  const width = Math.min(388, Math.max(280, viewport.width - edge * 2));
  const alignRight = variant === "episode" || variant === "player";
  const unclampedLeft = alignRight ? rect.right - width : rect.left;
  const left = Math.min(
    Math.max(viewport.left + edge, unclampedLeft),
    Math.max(viewport.left + edge, viewport.left + viewport.width - width - edge),
  );

  const spaceBelow = viewport.top + viewport.height - rect.bottom - gap - edge;
  const spaceAbove = rect.top - viewport.top - gap - edge;
  const wanted = Math.min(Math.max(desiredHeight || 560, 420), 680);
  // Flip completo: sotto solo se ci sta tutto il menu; altrimenti sopra
  // quando sopra c'è più spazio. Mai metà menu appoggiata sulle sezioni.
  const preferAbove = variant === "player" || (spaceBelow < wanted && spaceAbove > spaceBelow);
  const placement = preferAbove && spaceAbove > 180 ? "above" : "below";
  const available = placement === "above" ? spaceAbove : spaceBelow;
  const height = Math.max(220, Math.min(wanted, available, viewport.height - edge * 2));
  const top =
    placement === "above"
      ? Math.max(viewport.top + edge, rect.top - gap - height)
      : Math.min(rect.bottom + gap, viewport.top + viewport.height - edge - height);

  return {
    sheet: false,
    placement,
    left: Math.round(left),
    top: Math.round(Math.max(viewport.top + edge, top)),
    width: Math.round(width),
    height: Math.round(height),
    maxHeight: Math.round(height),
  };
}

export default function DownloadButton({
  mediaType,
  tmdbId,
  season,
  episode,
  title = "",
  earlyUntil = null,
  variant = "hero",
  onError = null,
}) {
  const { user } = useCurrentUser();
  const openAuthModal = useAuthModal((state) => state.openModal);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyHeight, setBusyHeight] = useState(null);
  const [error, setError] = useState("");
  const [position, setPosition] = useState(null);
  const [portalTarget, setPortalTarget] = useState(null);

  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const loadedKeyRef = useRef("");
  const keyboardOpenRef = useRef(false);
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const menuId = `dg-download-menu-${reactId}`;
  const identityKey = `${mediaType}:${tmdbId}:${season || ""}:${episode || ""}`;

  const ent = planEntitlements(user || null);
  const loadKey = `${identityKey}:${user?.id || "guest"}:${ent.tier || ""}:${ent.downloadMaxHeight || ""}`;
  const earlyLocked = isEarlyAccessActive(earlyUntil) && !ent.earlyAccess;
  const allowed = ent.downloadAllowed && !earlyLocked;
  const sortedOptions = useMemo(
    () => [...(options || [])].sort((a, b) => Number(b.height) - Number(a.height)),
    [options],
  );
  const bestAllowedHeight = sortedOptions.find((option) => option.available && option.allowed)?.height;

  const heroSubLabel = earlyLocked
    ? `${EARLY_LABEL_AFTER} per il tuo piano`
    : allowed
      ? ent.downloadMaxLabel
        ? `Fino a ${ent.downloadMaxLabel} · scegli qualità`
        : "Scegli la qualità"
      : "Disponibile con Pro e Unlimited";
  const menuSummary = earlyLocked
    ? EARLY_LABEL_UNLIMITED
    : allowed
      ? ent.downloadMaxLabel
        ? `Il tuo piano arriva fino a ${ent.downloadMaxLabel}`
        : "Scegli il file da scaricare"
      : "Pro fino a 1080p · Unlimited fino a 2K";

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      window.requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const menu = menuRef.current;
    const desiredHeight = menu ? Math.min(Math.max(menu.scrollHeight || 560, 560), 680) : 560;
    const next = computePosition(button, variant, desiredHeight);
    setPosition((previous) => {
      if (
        previous &&
        previous.sheet === next.sheet &&
        previous.placement === next.placement &&
        previous.left === next.left &&
        previous.top === next.top &&
        previous.width === next.width &&
        previous.maxHeight === next.maxHeight && previous.height === next.height &&
        previous.bottom === next.bottom
      ) {
        return previous;
      }
      return next;
    });
    setPortalTarget((previous) => {
      const nextTarget = portalTargetFor(button);
      return previous === nextTarget ? previous : nextTarget;
    });
  }, [variant]);

  // Se la stessa istanza passa a un altro film/episodio, le vecchie qualità
  // non devono restare in cache né il menu deve restare aperto sul titolo nuovo.
  useEffect(() => {
    setOpen(false);
    setOptions(null);
    setError("");
    loadedKeyRef.current = "";
  }, [identityKey]);

  useEffect(() => {
    const onOtherMenu = (event) => {
      if (event.detail !== menuId) setOpen(false);
    };
    window.addEventListener(MENU_EVENT, onOtherMenu);
    return () => window.removeEventListener(MENU_EVENT, onOtherMenu);
  }, [menuId]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updatePosition();
    if (keyboardOpenRef.current) {
      keyboardOpenRef.current = false;
      window.requestAnimationFrame(() => menuRef.current?.focus({ preventScroll: true }));
    }

    const onPointerDown = (event) => {
      if (buttonRef.current?.contains(event.target) || menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])];
      if (!items.length) return;
      event.preventDefault();
      const current = items.indexOf(document.activeElement);
      const nextIndex =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : event.key === "ArrowDown"
              ? (current + 1) % items.length
              : (current - 1 + items.length) % items.length;
      items[nextIndex]?.focus({ preventScroll: true });
    };
    const onScroll = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      const button = buttonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const viewport = viewportBox();
      const anchorVisible =
        rect.bottom > viewport.top &&
        rect.top < viewport.top + viewport.height &&
        rect.right > viewport.left &&
        rect.left < viewport.left + viewport.width;
      if (!anchorVisible && !window.matchMedia?.(SHEET_QUERY).matches) {
        setOpen(false);
        return;
      }
      updatePosition();
    };
    const onViewportChange = () => updatePosition();
    const onFullscreenChange = () => updatePosition();

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", onViewportChange);
    window.visualViewport?.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("scroll", onViewportChange);

    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined" && menuRef.current) {
      resizeObserver = new ResizeObserver(() => updatePosition());
      resizeObserver.observe(menuRef.current);
    }

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("orientationchange", onViewportChange);
      window.visualViewport?.removeEventListener("resize", onViewportChange);
      window.visualViewport?.removeEventListener("scroll", onViewportChange);
      resizeObserver?.disconnect();
    };
  }, [closeMenu, open, updatePosition]);

  // Altezza reale dopo caricamento/opzioni/errore: il popover desktop si
  // riclampia invece di uscire sopra o sotto lo schermo.
  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [error, loading, open, sortedOptions.length, updatePosition]);

  const loadOptions = useCallback(async () => {
    if (loadedKeyRef.current === loadKey || loading) return;
    setLoading(true);
    try {
      const data = await fetchDownloadOptions({ mediaType, tmdbId, season, episode });
      setOptions(data.options);
      loadedKeyRef.current = loadKey;
    } catch (loadError) {
      setOptions(FALLBACK);
      setError(loadError?.message || "Qualità non verificate: riprova");
    } finally {
      setLoading(false);
    }
  }, [episode, loadKey, loading, mediaType, season, tmdbId]);

  const toggle = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (open) {
      closeMenu(event.detail === 0);
      return;
    }
    keyboardOpenRef.current = event.detail === 0;
    setError("");
    setPortalTarget(portalTargetFor(buttonRef.current));
    setPosition(computePosition(buttonRef.current, variant, 560));
    window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: menuId }));
    setOpen(true);
    loadOptions();
  };

  const choose = async (option) => {
    if (!option.available || busyHeight !== null) return;
    if (!option.allowed) {
      closeMenu(false);
      if (!user) openAuthModal("login");
      else window.location.assign(option.upsell_url || "/premium");
      return;
    }
    setBusyHeight(option.height);
    setError("");
    try {
      await requestDownload({ mediaType, tmdbId, season, episode, qualityHeight: option.height });
      closeMenu(true);
    } catch (downloadError) {
      if (downloadError?.upsellUrl) {
        closeMenu(false);
        window.location.assign(downloadError.upsellUrl);
        return;
      }
      const message = downloadError?.message || "Download non disponibile";
      setError(message);
      onError?.(message);
    } finally {
      setBusyHeight(null);
    }
  };

  const menuStyle = position?.sheet
    ? { "--dg-download-sheet-bottom": position.bottom }
    : position
      ? {
          left: position.left,
          top: position.top,
          width: position.width,
          height: position.height,
          maxHeight: position.maxHeight,
          zIndex: 100000,
        }
      : undefined;

  const menu = open && portalTarget ? (
    <>
      {position?.sheet ? (
        <button
          type="button"
          className="dg-download-backdrop"
          data-testid="download-quality-backdrop"
          aria-label="Chiudi scelta qualità download"
          tabIndex={-1}
          onClick={() => closeMenu(true)}
        />
      ) : null}
      <div
        ref={menuRef}
        id={menuId}
        className={`dg-download-menu dg-download-menu--${variant}${position?.sheet ? " is-sheet" : " is-popover"}`}
        style={menuStyle}
        role="menu"
        aria-label={`Qualità download${title ? ` per ${title}` : ""}`}
        data-testid="download-quality-menu"
        data-placement={position?.placement || "below"}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="dg-download-menu__head">
          <span className="dg-download-menu__head-icon" aria-hidden="true">
            <DownloadRoundedIcon />
          </span>
          <span className="dg-download-menu__heading">
            <span className="dg-download-menu__eyebrow">Download</span>
            <strong>Scegli la qualità</strong>
            <small>{title || menuSummary}</small>
          </span>
          <button
            type="button"
            className="dg-download-menu__close"
            aria-label="Chiudi scelta qualità download"
            onClick={() => closeMenu(true)}
          >
            <CloseRoundedIcon aria-hidden="true" />
          </button>
        </div>

        <div className="dg-download-menu__summary">
          <span>{menuSummary}</span>
          {allowed && ent.downloadMaxLabel ? <strong>{ent.downloadMaxLabel}</strong> : null}
        </div>

        <div className="dg-download-menu__options" aria-live="polite">
          {loading && !sortedOptions.length ? (
            <>
              <span className="dg-download-menu__loading">
                <CircularProgress size={20} sx={{ color: "#fff" }} />
                Verifico i file disponibili…
              </span>
              {[0, 1, 2].map((item) => (
                <span key={item} className="dg-download-option is-skeleton" aria-hidden="true" />
              ))}
            </>
          ) : null}

          {sortedOptions.map((option) => {
            const isBest = option.height === bestAllowedHeight;
            const status = qualityStatus(option);
            const detail = [qualityDescription(option), sizeLabel(option.size_bytes)]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={option.height}
                type="button"
                role="menuitem"
                disabled={!option.available || busyHeight !== null}
                onClick={() => choose(option)}
                className={[
                  "dg-download-option",
                  option.allowed ? "is-allowed" : "is-locked",
                  !option.available ? "is-unavailable" : "",
                  isBest ? "is-best" : "",
                  option.height >= 2160 ? "is-uhd" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                data-testid={`download-quality-${option.height}`}
                aria-label={`${option.label}. ${detail}. ${status}`}
              >
                <span className="dg-download-option__quality">
                  <strong>{option.label}</strong>
                  {isBest ? <small>Migliore per te</small> : null}
                </span>
                <span className="dg-download-option__main">
                  <span>{detail}</span>
                </span>
                <span className="dg-download-option__status">
                  {busyHeight === option.height ? (
                    <CircularProgress size={20} sx={{ color: "currentColor" }} />
                  ) : option.allowed ? (
                    <CheckRoundedIcon aria-hidden="true" />
                  ) : (
                    <LockRoundedIcon aria-hidden="true" />
                  )}
                  <small>{busyHeight === option.height ? "Avvio…" : status}</small>
                </span>
              </button>
            );
          })}
        </div>

        <p className="dg-download-menu__note">
          Unlimited include fino a <strong>2K</strong>. Il <strong>4K UHD MKV</strong> originale
          richiede Unlimited Cinema attivo.
        </p>
        {error ? (
          <p className="dg-download-menu__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </>
  ) : null;

  return (
    <span className={`dg-download-wrap dg-download-wrap--${variant}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`dg-download dg-download--${variant}${allowed ? "" : " is-locked"}${open ? " is-open" : ""}`}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Scarica ${title}: scegli qualità`.trim()}
        title={variant === "hero" ? undefined : `Scarica ${title}`.trim()}
        data-testid={
          variant === "episode"
            ? "episode-download"
            : variant === "player"
              ? "player-download"
              : "detail-download"
        }
      >
        {variant === "hero" ? (
          <>
            <span className="dg-download__icon" aria-hidden="true">
              {allowed ? <DownloadRoundedIcon /> : <LockRoundedIcon />}
            </span>
            <span className="dg-download__text">
              <strong>Scarica</strong>
              <small>{heroSubLabel}</small>
            </span>
            <span className="dg-download__chevron" aria-hidden="true">
              <ExpandMoreRoundedIcon />
            </span>
          </>
        ) : (
          <>
            {allowed ? <DownloadRoundedIcon aria-hidden="true" /> : <LockRoundedIcon aria-hidden="true" />}
            <span className="dg-download__chevron-badge" aria-hidden="true">
              <ExpandMoreRoundedIcon />
            </span>
          </>
        )}
      </button>
      {menu ? createPortal(menu, portalTarget) : null}
    </span>
  );
}
