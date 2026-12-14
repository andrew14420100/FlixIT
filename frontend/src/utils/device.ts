// @ts-nocheck
/**
 * Identità del dispositivo per il limite dispositivi Premium.
 * Un id casuale persistente in localStorage: il backend lo salva solo
 * come hash e lo usa per contare i dispositivi collegati all'account
 * (Base 1, Pro 2, Unlimited illimitati, admin esenti).
 */
const DEVICE_KEY = "flixit_device_id";

export function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = (window.crypto?.randomUUID && window.crypto.randomUUID()) ||
        `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

export function deviceName(userAgent = (typeof navigator !== "undefined" ? navigator.userAgent : "")) {
  const ua = String(userAgent || "");
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Telefono Android";
  if (/Windows/i.test(ua)) return "PC Windows";
  if (/Macintosh/i.test(ua)) return "Mac";
  if (/Linux/i.test(ua)) return "Computer Linux";
  return "Dispositivo";
}

export function deviceHeaders() {
  const id = getDeviceId();
  return id ? { "X-Flixit-Device-Id": id, "X-Flixit-Device-Name": deviceName() } : {};
}

/** Logout completo: libera lo slot dispositivo lato server, poi pulisce la sessione locale. */
export async function logoutEverywhere(apiUrl = "") {
  const token = (() => { try { return localStorage.getItem("user_token"); } catch { return null; } })();
  if (token) {
    try {
      await fetch(`${apiUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, ...deviceHeaders() },
        keepalive: true,
      });
    } catch {}
  }
  try {
    localStorage.removeItem("user_token");
    localStorage.removeItem("admin_token");
  } catch {}
}
