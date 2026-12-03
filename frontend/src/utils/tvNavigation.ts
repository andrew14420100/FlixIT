/**
 * Navigazione con il telecomando sulle Smart TV (Tizen, webOS, Android TV, Fire TV, Vidaa...).
 *
 * I browser delle TV di solito non hanno il mouse: le frecce del telecomando devono spostare il
 * fuoco sull'elemento più vicino in quella direzione, OK lo attiva, "Indietro" torna alla pagina
 * precedente. Si attiva solo quando il browser si presenta come TV, così computer e telefoni
 * mantengono il comportamento normale delle frecce (scorrimento, cursori, campi di testo).
 */
const TV_UA = /smart-?tv|tizen|web0s|webos|hbbtv|netcast|viera|bravia|aft[a-z]|crkey|android tv|googletv|roku|vidaa/i;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
// Anteprime che compaiono sopra la scheda attiva: fanno parte della scheda, non sono una meta a sé
// (spostarvi il fuoco la chiude e il fuoco finirebbe sul vuoto).
const TRANSIENT = ".flixit-hover-trailer";
const BACK_KEYS = new Set(["GoBack", "BrowserBack", "Backspace", "XF86Back"]);
const BACK_CODES = new Set([10009 /* Tizen */, 461 /* webOS */]);

type Dir = "up" | "down" | "left" | "right";

export function isTvBrowser(ua = typeof navigator !== "undefined" ? navigator.userAgent : ""): boolean {
  return TV_UA.test(ua);
}

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.display !== "none" && s.pointerEvents !== "none" && !el.closest("[aria-hidden='true'],[inert]");
}

/**
 * Sceglie il candidato più vicino nella direzione. Prima vengono quelli allineati (che si sovrappongono
 * sulla stessa riga per destra/sinistra, sulla stessa colonna per su/giù): così la freccia destra resta
 * nella fila di schede invece di saltare al menu fisso in alto.
 */
export function pickNext(from: DOMRect, candidates: { el: HTMLElement; rect: DOMRect }[], dir: Dir) {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  const horizontal = dir === "left" || dir === "right";
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const { el, rect } of candidates) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let main: number;
    if (dir === "right") { if (x <= cx + 1 || rect.right <= from.right) continue; main = rect.left - from.right; }
    else if (dir === "left") { if (x >= cx - 1 || rect.left >= from.left) continue; main = from.left - rect.right; }
    else if (dir === "down") { if (y <= cy + 1 || rect.bottom <= from.bottom) continue; main = rect.top - from.bottom; }
    else { if (y >= cy - 1 || rect.top >= from.top) continue; main = from.top - rect.bottom; }
    const cross = horizontal ? Math.abs(y - cy) : Math.abs(x - cx);
    const aligned = horizontal
      ? rect.top < from.bottom && rect.bottom > from.top
      : rect.left < from.right && rect.right > from.left;
    const score = (aligned ? 0 : 1e6) + Math.max(main, 0) + cross * 2.5;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function move(dir: Dir): boolean {
  const current = document.activeElement as HTMLElement | null;
  const root = (document.querySelector("[role='dialog'][aria-modal='true']") as HTMLElement) || document.body;
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el !== current && visible(el) && !el.closest(TRANSIENT));
  if (!all.length) return false;
  if (!current || current === document.body || !root.contains(current)) {
    all[0].focus();
    return true;
  }
  const next = pickNext(current.getBoundingClientRect(), all.map((el) => ({ el, rect: el.getBoundingClientRect() })), dir);
  if (!next) return false;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

function typing(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !/^(button|checkbox|radio|submit|reset)$/i.test((el as HTMLInputElement).type)) || (el as HTMLElement).isContentEditable;
}

export function installTvNavigation(): void {
  if (typeof window === "undefined" || !isTvBrowser() || (window as any).__dgTvNav) return;
  (window as any).__dgTvNav = true;
  document.documentElement.classList.add("is-tv");
  const dirs: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
  window.addEventListener("keydown", (event) => {
    const active = document.activeElement;
    if ((BACK_KEYS.has(event.key) || BACK_CODES.has(event.keyCode)) && !typing(active)) {
      if (window.history.length > 1) { event.preventDefault(); window.history.back(); }
      return;
    }
    const dir = dirs[event.key];
    if (!dir || event.altKey || event.ctrlKey || event.metaKey) return;
    if (typing(active) && (dir === "left" || dir === "right")) return; // il cursore nel testo resta libero
    if (active instanceof HTMLInputElement && active.type === "range") return;
    if (move(dir)) event.preventDefault();
  }, true);
}
