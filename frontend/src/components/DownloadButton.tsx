// @ts-nocheck
/**
 * Pulsante «Scarica» secondo piano: Pro download 1080p, Unlimited/admin 4K,
 * Base/free upsell Premium, titolo in accesso anticipato upsell Unlimited.
 * L'autorizzazione vera è del backend (/api/premium/download/...): il click
 * avvia il download fisico del file MP4, nessun link viene mostrato/copiato.
 */
import { useState } from "react";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import CircularProgress from "@mui/material/CircularProgress";
import { useCurrentUser } from "src/hooks/useCurrentUser";
import { useAuthModal } from "src/store/authModal";
import {
  EARLY_LABEL_UNLIMITED, isEarlyAccessActive, planEntitlements, requestDownload,
} from "src/utils/premiumAccess";
import "./download-button.css";

export default function DownloadButton({
  mediaType, tmdbId, season, episode, title = "",
  earlyUntil = null, variant = "hero", onError = null,
}) {
  const { user } = useCurrentUser();
  const goPremium = (url = "/premium") => { window.location.assign(url); };
  const openAuthModal = useAuthModal((s) => s.openModal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ent = planEntitlements(user || null);
  const earlyActive = isEarlyAccessActive(earlyUntil);
  const earlyLocked = earlyActive && !ent.earlyAccess;
  const allowed = ent.downloadAllowed && !earlyLocked;
  const qualityLabel = ent.downloadMaxLabel;
  const label = variant === "episode"
    ? ""
    : allowed && qualityLabel ? `Scarica ${qualityLabel}` : "Scarica";
  const ariaLabel = earlyLocked
    ? `Scarica ${title}: ${EARLY_LABEL_UNLIMITED.toLowerCase()} con Unlimited`.trim()
    : allowed
      ? `Scarica ${title}${qualityLabel ? ` in ${qualityLabel}` : ""}`.trim()
      : `Scarica ${title}: incluso in Pro e Unlimited`.trim();

  const handleClick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (!allowed) {
      if (!user) openAuthModal("login");
      goPremium();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestDownload({ mediaType, tmdbId, season, episode });
    } catch (err) {
      if (err?.upsellUrl) {
        goPremium(err.upsellUrl);
        return;
      }
      const message = err?.message || "Download non disponibile. Riprova più tardi.";
      setError(message);
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`dg-download-wrap dg-download-wrap--${variant}`}>
      <button
        type="button"
        className={`dg-download dg-download--${variant}${allowed ? "" : " is-locked"}`}
        onClick={handleClick}
        disabled={busy}
        aria-label={ariaLabel}
        aria-busy={busy || undefined}
        title={error || ariaLabel}
        data-testid={variant === "episode" ? "episode-download" : "detail-download"}
      >
        {busy
          ? <CircularProgress size={variant === "episode" ? 18 : 20} sx={{ color: "#fff" }} />
          : allowed
            ? <DownloadRoundedIcon aria-hidden="true" />
            : <LockRoundedIcon aria-hidden="true" />}
        {label ? <span>{label}</span> : null}
      </button>
      {error ? (
        <span className={`dg-download-error dg-download-error--${variant}`} role="alert">{error}</span>
      ) : null}
    </span>
  );
}
