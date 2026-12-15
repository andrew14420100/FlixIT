// @ts-nocheck
/**
 * Diritti Premium lato UI (la verità è il server: entitlements in
 * /api/auth/me e enforcement su sorgenti/download).
 *
 * Piani approvati da Andrea (15 dicembre 2026):
 * - Base 4,99 €: fino a 720p, 1 dispositivo, 1 pubblicità, niente download.
 * - Pro 7,99 €: fino a 1080p, 2 dispositivi, senza pubblicità, download 1080p.
 * - Unlimited 11,99 €: fino a 4K, dispositivi illimitati, senza pubblicità,
 *   download fino a 4K e accesso anticipato di 24 ore ai nuovi contenuti.
 * - Free: fino a 720p, 2 pubblicità, niente download.
 * - Admin/superadmin: nessuna restrizione, uguali tra loro.
 */
import { playbackQuality, userToken } from "src/hooks/useCurrentUser";
import { parseAddedAt } from "./recentlyAdded";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

export function isAdminUser(user) {
  return user?.role === "admin" || user?.role === "superadmin";
}

export function planEntitlements(user) {
  const server = user?.entitlements;
  if (server && typeof server === "object" && server.tier) {
    return {
      tier: server.tier,
      planLabel: server.plan_label || "",
      exempt: Boolean(server.exempt),
      downloadAllowed: Boolean(server.download?.allowed),
      downloadMaxHeight: server.download?.max_height ?? null,
      downloadMaxLabel: server.download?.max_label || null,
      earlyAccess: Boolean(server.early_access),
    };
  }
  // Riserva per sessioni/cache precedenti: dal tetto qualità + ruolo.
  const quality = playbackQuality(user);
  const tier = isAdminUser(user) ? user.role : quality.tier;
  const downloadMaxHeight = tier === "pro" ? 1080
    : tier === "unlimited" ? 2160 : null;
  return {
    tier,
    planLabel: quality.planLabel,
    exempt: isAdminUser(user),
    downloadAllowed: isAdminUser(user) || downloadMaxHeight !== null,
    downloadMaxHeight,
    downloadMaxLabel: isAdminUser(user) || downloadMaxHeight === 2160
      ? "4K UHD" : downloadMaxHeight ? `${downloadMaxHeight}p` : null,
    earlyAccess: isAdminUser(user) || tier === "unlimited",
  };
}

/** Vero se l'accesso anticipato è ancora attivo (until nel futuro). */
export function isEarlyAccessActive(until, now = Date.now()) {
  const time = parseAddedAt(until);
  return time !== null && time > now;
}

/** "domani alle 21:30" / "il 16 dicembre alle 21:30" per l'upsell. */
export function formatAvailableAt(until, now = Date.now()) {
  const time = parseAddedAt(until);
  if (time === null) return "";
  const date = new Date(time);
  const timeLabel = date.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (value) => {
    const d = new Date(value);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((startOfDay(time) - startOfDay(now)) / 86400000);
  if (days <= 0) return `oggi alle ${timeLabel}`;
  if (days === 1) return `domani alle ${timeLabel}`;
  return `il ${date.toLocaleDateString("it-IT", { day: "numeric", month: "long" })} alle ${timeLabel}`;
}

export class DownloadError extends Error {
  code;
  upsellUrl;
  availableAt;
  constructor(message, detail = {}) {
    super(message);
    this.code = detail.code || "download_error";
    this.upsellUrl = detail.upsell_url || null;
    this.availableAt = detail.available_at || null;
  }
}

/**
 * Chiede al backend l'URL MP4 Bunny autorizzato e avvia il download.
 * Il piano, il tetto qualità e l'accesso anticipato li verifica il server.
 */
export async function requestDownload({ mediaType, tmdbId, season, episode }) {
  const token = userToken();
  const response = await fetch(
    `${API_URL}/api/premium/download/${mediaType === "tv" ? "tv" : "movie"}/${Number(tmdbId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(
        mediaType === "tv" ? { season: Number(season), episode: Number(episode) } : {},
      ),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.url) {
    const detail = (data && typeof data.detail === "object" && data.detail) || {};
    throw new DownloadError(
      detail.message || (typeof data?.detail === "string" ? data.detail
        : "Download non disponibile in questo momento. Riprova più tardi."),
      detail,
    );
  }
  const anchor = document.createElement("a");
  anchor.href = data.url;
  anchor.download = data.filename || "";
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return data;
}
