/**
 * Preferenza di qualità dei trailer scelta in «Impostazioni account»:
 * - "auto": automatica intelligente (predefinita);
 * - "max": massima qualità che rete e dispositivo reggono;
 * - "saver": risparmio dati.
 * Si salva nel browser e, con l'account, anche sul server (vale su tutti i dispositivi).
 */
export type QualityPref = "auto" | "max" | "saver";

const KEY = "dg:video-quality";
export const QUALITY_EVENT = "dg-video-quality-changed";
const VALID: QualityPref[] = ["auto", "max", "saver"];

export function getQualityPref(): QualityPref {
  try {
    const value = localStorage.getItem(KEY) as QualityPref | null;
    return value && VALID.includes(value) ? value : "auto";
  } catch {
    return "auto";
  }
}

/** Salva la preferenza in locale e avvisa i player aperti, che si adeguano senza ripartire. */
export function setQualityPref(value: QualityPref, { sync = true } = {}) {
  if (!VALID.includes(value)) return;
  try { localStorage.setItem(KEY, value); } catch { /* navigazione privata */ }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(QUALITY_EVENT, { detail: value }));
  if (!sync) return;
  let token = "";
  try { token = localStorage.getItem("user_token") || ""; } catch { /* */ }
  if (!token) return;
  const base = (process.env.REACT_APP_BACKEND_URL as string) || "";
  fetch(`${base}/api/user/video-quality`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ quality: value }),
  }).catch(() => undefined);
}
