/**
 * Regole comuni per i video del sito (trailer automatici e player della scheda).
 *
 * - I trailer automatici partono solo dopo che la pagina è pronta (evento load + un momento di quiete),
 *   così immagini, testi e dati arrivano prima del video.
 * - Con «Riduci movimento» o con il risparmio dati attivo non parte nulla da solo: resta l'immagine e il
 *   trailer si avvia con un tocco.
 * - Un solo video alla volta: quando ne parte uno, quello che stava andando si mette in pausa e riprende
 *   quando il nuovo si chiude.
 * - Sui dispositivi Apple l'HLS si riproduce con il lettore di sistema: hls.js scarica i segmenti con
 *   richieste che WebKit sottopone ai controlli CORS, e alcune CDN dei trailer non li superano.
 */

type Connection = { saveData?: boolean; effectiveType?: string };

function connection(): Connection | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as any;
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Risparmio dati attivo o rete 2G: niente video che si scaricano da soli. */
export function saveDataMode(): boolean {
  const c = connection();
  if (!c) return false;
  if (c.saveData) return true;
  const type = String(c.effectiveType || "").toLowerCase();
  return type === "slow-2g" || type === "2g";
}

export function autoplayAllowed(): boolean {
  return !prefersReducedMotion() && !saveDataMode();
}

let settled: Promise<void> | null = null;

// Ultimo «elemento più grande» disegnato (LCP): il trailer aspetta che la pagina abbia smesso di
// cambiare il suo contenuto principale, così l'immagine di copertina arriva sempre prima del video.
let lastLcpAt = 0;
if (typeof window !== "undefined" && typeof PerformanceObserver !== "undefined") {
  try {
    new PerformanceObserver(() => { lastLcpAt = performance.now(); })
      .observe({ type: "largest-contentful-paint", buffered: true } as PerformanceObserverInit);
  } catch { /* browser senza LCP (Safari, Firefox): vale solo l'evento load */ }
}

/**
 * Si risolve quando la pagina ha finito di caricare, il contenuto principale è disegnato (nessun nuovo
 * LCP da 1 s, al massimo 5 s dopo load) e il browser è libero. Una sola promessa per tutta la
 * sessione: dopo il primo caricamento le navigazioni interne non aspettano.
 */
export function pageSettled(): Promise<void> {
  if (settled) return settled;
  settled = new Promise<void>((resolve) => {
    if (typeof window === "undefined") return resolve();
    const idle = () => {
      const ric = (window as any).requestIdleCallback;
      if (ric) ric(() => resolve(), { timeout: 2500 });
      else window.setTimeout(resolve, 600);
    };
    const afterLoad = () => {
      const loadAt = performance.now();
      const check = () => {
        const now = performance.now();
        if (now - Math.max(lastLcpAt, loadAt) >= 1000 || now - loadAt >= 5000) idle();
        else window.setTimeout(check, 250);
      };
      check();
    };
    if (document.readyState === "complete") afterLoad();
    else window.addEventListener("load", afterLoad, { once: true });
  });
  return settled;
}

/** Dispositivo Apple (iPhone, iPad, Safari su Mac): HLS con il lettore di sistema. */
export function prefersNativeHls(video?: HTMLVideoElement | null): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const touchMac = /Macintosh/.test(ua) && (navigator as any).maxTouchPoints > 1;
  const apple = /iPhone|iPad|iPod/.test(ua) || touchMac ||
    (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\/|OPR\/|Firefox/.test(ua));
  if (!apple) return false;
  const probe = video || (typeof document !== "undefined" ? document.createElement("video") : null);
  return !!probe?.canPlayType?.("application/vnd.apple.mpegurl");
}

// ---- Un solo video alla volta ------------------------------------------------------------------

type Owner = { pause: () => void; resume: () => void };
const stack: Owner[] = [];

/**
 * Chiamata quando un video inizia a suonare. Mette in pausa quello che stava suonando e restituisce la
 * funzione da chiamare quando questo video si ferma o si chiude: il precedente riprende.
 */
export function claimPlayback(owner: Owner): () => void {
  const current = stack[stack.length - 1];
  if (current === owner) return () => releasePlayback(owner);
  const index = stack.indexOf(owner);
  if (index >= 0) stack.splice(index, 1);
  if (current) current.pause();
  stack.push(owner);
  return () => releasePlayback(owner);
}

function releasePlayback(owner: Owner) {
  const index = stack.indexOf(owner);
  if (index < 0) return;
  const wasTop = index === stack.length - 1;
  stack.splice(index, 1);
  if (wasTop) stack[stack.length - 1]?.resume();
}

/** Solo per i test. */
export function __resetVideoBudget() {
  stack.length = 0;
  settled = null;
}
