// @ts-nocheck
/**
 * Diritti Premium lato UI (la verità è il server: entitlements in
 * /api/auth/me e enforcement su sorgenti/download).
 *
 * Piani approvati da Andrea (15 dicembre 2026), con Sconto Natale sul solo
 * mensile (Base 3,99 invece di 4,99 €, Pro 6,49 invece di 7,99 €,
 * Unlimited 9,99 invece di 11,99 €; 3/6/12 mesi invariati):
 * - Base: fino a 720p, 1 dispositivo, 1 pubblicità, niente download,
 *   novità dopo 24 ore.
 * - Pro: fino a 1080p, 2 dispositivi, senza pubblicità, download 1080p,
 *   novità dopo 24 ore.
 * - Unlimited: fino a 4K, dispositivi illimitati, senza pubblicità,
 *   download fino a 2K, 4K UHD MKV con Unlimited Cinema, novità subito, prime 24 ore solo per te.
 * - Free: fino a 720p, 2 pubblicità, niente download, novità dopo 24 ore.
 * - Admin/superadmin: nessuna restrizione, uguali tra loro.
 */
import { playbackQuality, userToken } from "src/hooks/useCurrentUser";
import { parseAddedAt } from "./recentlyAdded";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

/** Diciture novità uguali ovunque (scheda, upsell, Premium). */
export const EARLY_LABEL_UNLIMITED = "Novità subito, prime 24 ore solo per te";
export const EARLY_LABEL_AFTER = "Novità dopo 24 ore";
/** Sulle card solo la forma breve: niente testi lunghi sopra la copertina. */
export const EARLY_BADGE_LABEL = "Solo Unlimited";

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
      unlimitedCinema: server.unlimited_cinema || null,
    };
  }
  // Riserva per sessioni/cache precedenti: dal tetto qualità + ruolo.
  const quality = playbackQuality(user);
  const tier = isAdminUser(user) ? user.role : quality.tier;
  const cinema = Boolean(user?.unlimited_cinema?.active) && tier === "unlimited";
  const downloadMaxHeight = tier === "pro" ? 1080
    : cinema ? 2160 : tier === "unlimited" ? 1440 : null;
  return {
    tier,
    planLabel: quality.planLabel,
    exempt: isAdminUser(user),
    downloadAllowed: isAdminUser(user) || downloadMaxHeight !== null,
    downloadMaxHeight,
    downloadMaxLabel: isAdminUser(user) || downloadMaxHeight === 2160
      ? "4K UHD MKV" : downloadMaxHeight === 1440 ? "2K" : downloadMaxHeight ? `${downloadMaxHeight}p` : null,
    earlyAccess: isAdminUser(user) || tier === "unlimited",
    unlimitedCinema: user?.unlimited_cinema || null,
  };
}

/** Vero se la finestra "novità subito" Unlimited è ancora attiva. */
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
 * Unico percorso di download accettato: quello backend con token firmato
 * monouso. URL diretti (Bunny/HLS/.m3u8) vengono rifiutati: il link del
 * file non deve mai essere mostrato né copiato, Chrome scarica da solo
 * grazie al Content-Disposition del backend.
 */
const DOWNLOAD_FILE_PATH_RE = /^\/api\/premium\/download\/file\/[A-Za-z0-9._~-]+$/;

export function isSafeDownloadPath(value) {
  return typeof value === "string" && DOWNLOAD_FILE_PATH_RE.test(value);
}

/**
 * Chiede al backend il percorso di download autorizzato e lo avvia.
 * Il piano, il tetto qualità e l'accesso anticipato li verifica il server;
 * il file MP4/originale arriva in streaming dal backend (niente blob in
 * memoria, adatto a file da diversi GB).
 */
export async function requestDownload({ mediaType, tmdbId, season, episode, qualityHeight }) {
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
      body: JSON.stringify({
        ...(mediaType === "tv" ? { season: Number(season), episode: Number(episode) } : {}),
        ...(qualityHeight ? { quality_height: Number(qualityHeight) } : {}),
      }),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !isSafeDownloadPath(data?.download_url)) {
    const detail = (data && typeof data.detail === "object" && data.detail) || {};
    throw new DownloadError(
      detail.message || (typeof data?.detail === "string" ? data.detail
        : "Download non disponibile in questo momento. Riprova più tardi."),
      detail,
    );
  }
  const anchor = document.createElement("a");
  anchor.href = `${API_URL}${data.download_url}`;
  anchor.download = data.filename || "";
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Il percorso con token non esce da qui: niente da mostrare o copiare.
  return {
    filename: data.filename || "",
    quality_label: data.quality_label || "",
    height: data.height ?? null,
    kind: data.kind || "",
    size_bytes: data.size_bytes ?? null,
  };
}


export async function fetchDownloadOptions({ mediaType, tmdbId, season, episode }) {
  const token = userToken();
  const query = mediaType === "tv" ? `?season=${Number(season)}&episode=${Number(episode)}` : "";
  const response = await fetch(`${API_URL}/api/premium/download/options/${mediaType === "tv" ? "tv" : "movie"}/${Number(tmdbId)}${query}`, {
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(data?.options)) throw new DownloadError(data?.detail?.message || "Qualità download non disponibili");
  return data;
}
