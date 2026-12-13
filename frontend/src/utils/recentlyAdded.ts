// Badge «Appena aggiunto»: un titolo è una novità per due settimane
// dalla data in cui è entrato nel catalogo (`added_at` del backend).
export const RECENTLY_ADDED_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
// Piccola tolleranza per orologi non allineati tra server e browser:
// una data nel futuro entro 6 ore conta come «appena aggiunto»,
// oltre è un dato sbagliato e non mostra il badge.
const FUTURE_SKEW_MS = 6 * 60 * 60 * 1000;

/**
 * Interpreta `added_at` del backend. Arriva come ISO 8601, a volte senza
 * fuso orario (es. "2026-12-13T11:59:00.849000"): in quel caso è UTC,
 * non ora locale del browser.
 */
export function parseAddedAt(addedAt: unknown): number | null {
  if (typeof addedAt !== "string") return null;
  const text = addedAt.trim();
  if (!text) return null;
  const hasTimezone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(text);
  const time = Date.parse(hasTimezone ? text : `${text}Z`);
  return Number.isFinite(time) ? time : null;
}

/** Vero se il titolo è entrato nel catalogo negli ultimi 14 giorni. */
export function isRecentlyAdded(addedAt: unknown, now: number = Date.now()): boolean {
  const added = parseAddedAt(addedAt);
  if (added === null || !Number.isFinite(now)) return false;
  const age = now - added;
  return age >= -FUTURE_SKEW_MS && age <= RECENTLY_ADDED_DAYS * DAY_MS;
}
