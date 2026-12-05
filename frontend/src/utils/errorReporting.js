// Segnala al backend gli errori JavaScript non gestiti, per accorgersene prima delle segnalazioni degli utenti.
// Al massimo 5 per pagina, senza duplicati, senza parametri negli indirizzi e senza dati dell'account.
import { RELEASES } from "src/config/release";

const ENDPOINT = "/api/public/client-errors";
const MAX_PER_PAGE = 5;

function stripQuery(value) {
  return String(value || "").replace(/[?#].*$/, "").slice(0, 300);
}

function browserName() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const match = /(Edg|OPR|Firefox|CriOS|Chrome|Version)\/(\d+)/.exec(ua);
  const name = match ? { Edg: "Edge", OPR: "Opera", CriOS: "Chrome iOS", Version: "Safari" }[match[1]] || match[1] : "altro";
  const mobile = /Mobi|Android|iPhone|iPad/.test(ua) ? " mobile" : "";
  return `${name}${match ? " " + match[2] : ""}${mobile}`.slice(0, 40);
}

export function createErrorReporter({ send, max = MAX_PER_PAGE } = {}) {
  const seen = new Set();
  let sent = 0;
  return function report(kind, error, extra = {}) {
    if (sent >= max) return false;
    const message = String(error?.message || error || "").slice(0, 600);
    if (!message || /ResizeObserver loop|Script error\.?$/i.test(message)) return false; // rumore noto, senza informazioni
    if (error?.name === "AbortError") return false; // richieste annullate di proposito
    const key = `${kind}|${message}|${extra.source || ""}|${extra.line || 0}`;
    if (seen.has(key)) return false;
    seen.add(key);
    sent += 1;
    send({
      kind,
      message,
      source: stripQuery(extra.source || ""),
      line: Number(extra.line) || 0,
      column: Number(extra.column) || 0,
      page: stripQuery(typeof window !== "undefined" ? window.location.pathname : ""),
      release: RELEASES?.[0]?.version || "",
      browser: browserName(),
    });
    return true;
  };
}

export function installErrorReporting() {
  if (typeof window === "undefined" || window.__dgErrorReporting) return null;
  window.__dgErrorReporting = true;
  const send = (payload) => {
    try {
      const body = JSON.stringify(payload);
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }))) return;
      fetch(ENDPOINT, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
    } catch {
      // la segnalazione è facoltativa: non deve mai generare un altro errore
    }
  };
  const report = createErrorReporter({ send });
  window.addEventListener("error", (event) => {
    report("error", event.error || event.message, { source: event.filename, line: event.lineno, column: event.colno });
  });
  window.addEventListener("unhandledrejection", (event) => report("promise", event.reason));
  window.__dgReportError = report;
  return report;
}
