/**
 * Conteggio delle visite di prima parte: invia al backend solo il percorso della pagina e, all'inizio
 * di una sessione, il sito di provenienza. Niente cookie, niente identificativi: il server salva
 * contatori aggregati per giorno (vedi backend/services/site_stats.py).
 */
const SESSION_KEY = "dg:visit-session";
let lastPath = "";

function sessionStarted(): boolean {
  try {
    if (window.sessionStorage.getItem(SESSION_KEY)) return false;
    window.sessionStorage.setItem(SESSION_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function recordVisit(pathname: string) {
  if (typeof window === "undefined" || !pathname || pathname === lastPath) return;
  if (navigator.webdriver) return; // test automatici e strumenti di misura non sono visite
  lastPath = pathname;
  const start = sessionStarted();
  const body = JSON.stringify({ path: pathname, start, ref: start ? document.referrer || "" : "" });
  const url = `${process.env.REACT_APP_BACKEND_URL || ""}/api/public/visit`;
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon && navigator.sendBeacon(url, blob)) return;
  } catch {
    /* si prova con fetch */
  }
  fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
}
