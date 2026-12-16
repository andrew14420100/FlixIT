// @ts-nocheck
/** «Richiedi un titolo»: stati, etichette e regole condivise tra pagina pubblica e admin. */

export const TITLE_REQUEST_STATUSES = [
  { key: "pending", label: "In attesa", color: "#fbbf24" },
  { key: "accepted", label: "Accettata", color: "#38bdf8" },
  { key: "in_progress", label: "In lavorazione", color: "#c084fc" },
  { key: "added", label: "Aggiunta", color: "#4ade80" },
  { key: "rejected", label: "Non accolta", color: "#ff5a63" },
];

export const statusMeta = (status) =>
  TITLE_REQUEST_STATUSES.find((s) => s.key === status) || TITLE_REQUEST_STATUSES[0];

export const mediaTypeLabel = (type) => (type === "tv" ? "Serie TV" : "Film");

export function posterUrl(posterPath, size = "w185") {
  const raw = String(posterPath || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://image.tmdb.org/t/p/${size}` + (raw.startsWith("/") ? raw : `/${raw}`);
}

export const normalizeTitle = (value) =>
  String(value || "")
    .trim()
    .toLocaleLowerCase("it-IT")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Anno plausibile da input libero: intero tra 1900 e anno prossimo, altrimenti null. */
export function parseYear(value) {
  const year = Number.parseInt(String(value ?? "").trim(), 10);
  if (!Number.isFinite(year)) return null;
  const max = new Date().getFullYear() + 2;
  return year >= 1900 && year <= max ? year : null;
}

/** Payload POST /api/title-requests: i campi facoltativi vuoti vengono omessi. */
export function buildTitleRequestPayload({ title, year, mediaType, tmdbId, posterPath, note }) {
  const payload = {
    title: String(title || "").trim(),
    media_type: mediaType === "tv" ? "tv" : "movie",
  };
  const parsedYear = parseYear(year);
  if (parsedYear) payload.year = parsedYear;
  const parsedTmdb = Number.parseInt(String(tmdbId ?? ""), 10);
  if (Number.isFinite(parsedTmdb) && parsedTmdb > 0) payload.tmdb_id = parsedTmdb;
  if (posterPath) payload.poster_path = posterPath;
  const cleanNote = String(note || "").trim();
  if (cleanNote) payload.note = cleanNote;
  return payload;
}

/**
 * Duplicato tra le mie richieste ancora aperte: stesso TMDB, oppure stesso
 * titolo normalizzato + tipo (e anno, se entrambi presenti). Le richieste
 * chiuse (aggiunta / non accolta) non bloccano una nuova richiesta.
 */
export function findDuplicateRequest(items, candidate) {
  const list = Array.isArray(items) ? items : [];
  const candTmdb = Number(candidate?.tmdb_id || candidate?.tmdbId || 0) || null;
  const candType = candidate?.media_type || candidate?.mediaType || candidate?.type || "movie";
  const candTitle = normalizeTitle(candidate?.title);
  const candYear = parseYear(candidate?.year);
  if (!candTitle && !candTmdb) return null;
  return (
    list.find((item) => {
      if (!item || item.status === "rejected" || item.status === "added") return false;
      const itemType = item.media_type || item.type || "movie";
      if (itemType !== candType) return false;
      const itemTmdb = Number(item.tmdb_id || item.tmdbId || 0) || null;
      if (candTmdb && itemTmdb) return candTmdb === itemTmdb;
      if (!candTitle || normalizeTitle(item.title) !== candTitle) return false;
      const itemYear = parseYear(item.year);
      return !candYear || !itemYear || candYear === itemYear;
    }) || null
  );
}

/** Messaggio d'errore leggibile dalle risposte API (detail stringa o oggetto). */
export function apiErrorMessage(data, fallback) {
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && detail.message) return String(detail.message);
  if (data?.message) return String(data.message);
  return fallback;
}

export const isDuplicateError = (status, data) =>
  status === 409 ||
  data?.detail?.code === "duplicate" ||
  data?.code === "duplicate" ||
  /già|duplicat|already/i.test(apiErrorMessage(data, ""));
