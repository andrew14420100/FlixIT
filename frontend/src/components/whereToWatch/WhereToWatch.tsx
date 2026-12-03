// @ts-nocheck
/**
 * «Dove guardarlo»: popup in vetro con le piattaforme italiane (abbonamento,
 * gratis, noleggio, acquisto) dove si trova un titolo. Dati TMDB / JustWatch.
 *
 * Si apre da qualunque punto del sito con openWhereToWatch({ mediaType, id, title, backdrop });
 * il popup vero e proprio (WhereToWatchHost) è montato una sola volta nel layout.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { API_ENDPOINT_URL, TMDB_V3_API_KEY } from "src/constant";
import { API_URL } from "src/pages/detail/detailUtils";
import "./where-to-watch.css";
import { useUserFeatures, keyOf as alertKey } from "src/store/userFeatures";

export const WTW_OPEN_EVENT = "flixit:where-to-watch";

export function openWhereToWatch(target) {
  if (typeof window === "undefined" || !target?.id) return;
  window.dispatchEvent(new CustomEvent(WTW_OPEN_EVENT, { detail: target }));
}

/* ---------- Dati ---------- */

const CATEGORIES = [
  { key: "flatrate", label: "Abbonamento", note: "Incluso nell'abbonamento" },
  { key: "free", label: "Gratis", note: "Gratis" },
  { key: "ads", label: "Con pubblicità", note: "Gratis con pubblicità" },
  { key: "rent", label: "Noleggio", note: "A noleggio" },
  { key: "buy", label: "Acquisto", note: "Da acquistare" },
];

const cache = new Map();
const CACHE_MS = 6 * 60 * 60 * 1000;

async function fetchProviders(mediaType, id, fallbackTitle) {
  const key = mediaType + ":" + id;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  // 1) TMDB: titolo, anno ed elenco delle piattaforme (usato se JustWatch non risponde).
  const url = API_ENDPOINT_URL + "/" + mediaType + "/" + id +
    "?api_key=" + TMDB_V3_API_KEY + "&language=it-IT&append_to_response=watch/providers";
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("tmdb " + response.status);
  const payload = await response.json();
  const title = payload?.title || payload?.name || fallbackTitle || "";
  const original = payload?.original_title || payload?.original_name || "";
  const year = Number(String(payload?.release_date || payload?.first_air_date || "").slice(0, 4)) || 0;
  const it = payload?.["watch/providers"]?.results?.IT || {};

  // 2) JustWatch (dal nostro server): link diretti, qualità e prezzi.
  let offers = null;
  try {
    const params = new URLSearchParams({ title, original_title: original });
    if (year) params.set("year", String(year));
    const res = await fetch(API_URL + "/api/public/where-to-watch/" + mediaType + "/" + id + "?" + params, {
      headers: { Accept: "application/json" },
    });
    const body = res.ok ? await res.json() : null;
    if (body?.found) offers = body.groups || {};
  } catch {
    offers = null;
  }

  const groups = {};
  CATEGORIES.forEach(({ key: group }) => {
    if (offers) {
      groups[group] = (offers[group] || []).map((row) => ({
        id: row.id,
        name: row.name,
        logo: row.logo,
        url: row.url || providerUrl(row.name, title, it.link),
        options: row.options || [],
      }));
      return;
    }
    const seen = new Set();
    groups[group] = (it[group] || [])
      .slice()
      .sort((a, b) => Number(a.display_priority || 99) - Number(b.display_priority || 99))
      .filter((p) => {
        if (!p?.provider_id || seen.has(p.provider_id)) return false;
        seen.add(p.provider_id);
        return true;
      })
      .map((p) => ({
        id: p.provider_id,
        name: p.provider_name,
        logo: logoUrl(p.logo_path),
        url: providerUrl(p.provider_name, title, it.link),
        options: [],
      }));
  });

  const data = { groups, detailed: !!offers, title, original, year };
  cache.set(key, { at: Date.now(), data });
  return data;
}

const euro = (() => {
  try {
    return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  } catch {
    return { format: (n) => Number(n).toFixed(2).replace(".", ",") + " €" };
  }
})();

/** Qualità e prezzi della riga: le qualità con lo stesso prezzo diventano un solo chip. */
function chipsFor(options) {
  const chips = [];
  (options || []).forEach((o) => {
    const price = o.price ? euro.format(o.price) : "";
    const last = chips[chips.length - 1];
    if (last && last.price === price) last.qualities.push(o.quality);
    else chips.push({ qualities: [o.quality], price });
  });
  return chips;
}

/* Link diretto alla ricerca del titolo sulla piattaforma; se non la conosciamo,
   la pagina TMDB del titolo (con i collegamenti JustWatch). */
const SITES = [
  [/netflix/i, (q) => "https://www.netflix.com/search?q=" + q],
  [/prime video|amazon video|amazon/i, (q) => "https://www.primevideo.com/search?phrase=" + q],
  [/disney/i, (q) => "https://www.disneyplus.com/search?q=" + q],
  [/apple tv/i, (q) => "https://tv.apple.com/it/search?term=" + q],
  [/google play/i, (q) => "https://play.google.com/store/search?c=movies&q=" + q],
  [/youtube/i, (q) => "https://www.youtube.com/results?search_query=" + q],
  [/raiplay/i, (q) => "https://www.raiplay.it/ricerca.html?q=" + q],
  [/rakuten/i, (q) => "https://www.rakuten.tv/it/search?q=" + q],
  [/mubi/i, (q) => "https://mubi.com/it/search/films?query=" + q],
  [/crunchyroll/i, (q) => "https://www.crunchyroll.com/search?q=" + q],
  [/^now\b|now tv/i, () => "https://www.nowtv.it/"],
  [/mediaset|infinity/i, () => "https://mediasetinfinity.mediaset.it/"],
  [/paramount/i, () => "https://www.paramountplus.com/it/"],
  [/timvision/i, () => "https://www.timvision.it/"],
  [/chili/i, () => "https://it.chili.com/"],
  [/discovery/i, () => "https://www.discoveryplus.com/it"],
];

function providerUrl(providerName, title, fallback) {
  const name = String(providerName || "");
  const query = encodeURIComponent(String(title || "").trim());
  const match = SITES.find(([pattern]) => pattern.test(name));
  if (match && query) return match[1](query);
  return fallback || "https://www.justwatch.com/it";
}

function logoUrl(path) {
  return path ? "https://image.tmdb.org/t/p/w154" + path : "";
}

/* ---------- Icone ---------- */

export function WhereToWatchIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="4.5" width="19" height="13" rx="3" stroke="currentColor" strokeWidth="2" />
      <path d="M8 21h8M12 17.5V21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M10.2 8.6v4.8l4-2.4-4-2.4Z" fill="currentColor" />
    </svg>
  );
}

const CloseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

const ArrowIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7 17L17 7M9 7h8v8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ---------- Popup ---------- */

function reducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export default function WhereToWatchHost() {
  const priceAlerts = useUserFeatures((st) => st.price);
  const togglePrice = useUserFeatures((st) => st.togglePrice);
  const [target, setTarget] = useState(null);
  const [phase, setPhase] = useState("closed"); // closed | open | closing
  const [state, setState] = useState({ status: "idle", data: null });
  const [tab, setTab] = useState("flatrate");
  const [drag, setDrag] = useState(0);
  const closeRef = useRef(null);
  const sheetRef = useRef(null);
  const lastFocus = useRef(null);
  const dragStart = useRef(null);
  const closeTimer = useRef(0);

  const load = useCallback(async (next) => {
    setState({ status: "loading", data: null });
    try {
      const data = await fetchProviders(next.mediaType === "tv" ? "tv" : "movie", next.id, next.title);
      const first = CATEGORIES.find((c) => data.groups[c.key]?.length);
      setTab(first ? first.key : "flatrate");
      setState({ status: "ready", data });
    } catch {
      setState({ status: "error", data: null });
    }
  }, []);

  useEffect(() => {
    const onOpen = (event) => {
      const next = event?.detail;
      if (!next?.id) return;
      window.clearTimeout(closeTimer.current);
      lastFocus.current = document.activeElement;
      setTarget(next);
      setDrag(0);
      setPhase("open");
      void load(next);
    };
    window.addEventListener(WTW_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WTW_OPEN_EVENT, onOpen);
  }, [load]);

  const close = useCallback(() => {
    setPhase((current) => (current === "open" ? "closing" : current));
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setPhase("closed");
      setTarget(null);
      setDrag(0);
      try { lastFocus.current?.focus?.(); } catch {}
    }, reducedMotion() ? 0 : 320);
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  // Pagina bloccata sotto il popup, Esc per chiudere, focus sul pulsante X.
  useEffect(() => {
    if (phase !== "open") return undefined;
    const { body } = document;
    const previous = body.style.overflow;
    body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 60);
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) return;
      const nodes = sheetRef.current.querySelectorAll("button, a[href]");
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      body.style.overflow = previous;
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
    };
  }, [phase, close]);

  // Su telefono il pannello si chiude anche trascinandolo verso il basso.
  const onPointerDown = (event) => {
    if (event.pointerType === "mouse" || event.target?.closest?.("button, a")) return;
    dragStart.current = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (dragStart.current == null) return;
    setDrag(Math.max(0, event.clientY - dragStart.current));
  };
  const onPointerUp = () => {
    if (dragStart.current == null) return;
    dragStart.current = null;
    if (drag > 110) close();
    else setDrag(0);
  };

  if (phase === "closed" || !target || typeof document === "undefined") return null;

  const groups = state.data?.groups || {};
  const tabs = CATEGORIES.filter((c) => groups[c.key]?.length);
  const activeIndex = Math.max(0, tabs.findIndex((c) => c.key === tab));
  const active = tabs[activeIndex];
  const list = active ? groups[active.key] : [];
  const isTV = target.mediaType === "tv";
  const priced = active && (active.key === "rent" || active.key === "buy");
  // Prezzo più basso tra le piattaforme della scheda attiva (noleggio o acquisto).
  const lowest = priced
    ? Math.min(...list.flatMap((p) => (p.options || []).map((o) => o.price).filter(Boolean)), Infinity)
    : Infinity;
  const hasPrices = Number.isFinite(lowest);
  const followingPrice = priceAlerts.some((p) => p.key === alertKey(target.mediaType, target.id));

  return createPortal(
    <div
      className={"wtw" + (phase === "closing" ? " is-closing" : "")}
      data-testid="where-to-watch"
      onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div
        ref={sheetRef}
        className={"wtw__sheet" + (drag ? " is-dragging" : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wtw-title"
        style={drag ? { transform: "translate3d(0," + drag + "px,0)" } : undefined}
      >
        <div className="wtw__top" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          {target.backdrop ? (
            <div className="wtw__art" aria-hidden="true" style={{ backgroundImage: "url(" + JSON.stringify(target.backdrop) + ")" }} />
          ) : null}
          <div className="wtw__art-fade" aria-hidden="true" />
          <span className="wtw__grabber" aria-hidden="true" />
          <button ref={closeRef} type="button" className="wtw__close" aria-label="Chiudi" onClick={close} data-testid="where-to-watch-close">
            <CloseIcon />
          </button>
          <div className="wtw__head">
            <span className="wtw__eyebrow"><WhereToWatchIcon size={15} />Dove guardarlo in Italia</span>
            <h2 id="wtw-title" className="wtw__title">{target.title || (isTV ? "Questa serie" : "Questo film")}</h2>
          </div>
        </div>

        <div className="wtw__body">
          {state.status === "loading" ? (
            <div className="wtw__list" aria-busy="true" aria-label="Caricamento piattaforme">
              {[0, 1, 2].map((i) => (
                <div key={i} className="wtw__skeleton" style={{ "--i": i }} />
              ))}
            </div>
          ) : null}

          {state.status === "error" ? (
            <div className="wtw__empty">
              <p className="wtw__empty-title">Impossibile caricare le piattaforme</p>
              <p className="wtw__empty-text">Controlla la connessione e riprova.</p>
              <button type="button" className="wtw__retry" onClick={() => load(target)}>Riprova</button>
            </div>
          ) : null}

          {state.status === "ready" && !tabs.length ? (
            <div className="wtw__empty" data-testid="where-to-watch-empty">
              <span className="wtw__empty-icon"><WhereToWatchIcon size={28} /></span>
              <p className="wtw__empty-title">Non è in streaming in Italia, per ora</p>
              <p className="wtw__empty-text">
                Nessuna piattaforma italiana {isTV ? "offre questa serie" : "offre questo film"} al momento. I cataloghi cambiano spesso: riprova più avanti.
              </p>
            </div>
          ) : null}

          {state.status === "ready" && tabs.length ? (
            <>
              {tabs.length > 1 ? (
                <div
                  className="wtw__tabs"
                  role="tablist"
                  aria-label="Tipo di offerta"
                  style={{ "--n": tabs.length, "--x": activeIndex }}
                >
                  <span className="wtw__tabs-pill" aria-hidden="true" />
                  {tabs.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      role="tab"
                      aria-selected={c.key === active.key}
                      className={"wtw__tab" + (c.key === active.key ? " is-on" : "")}
                      onClick={() => setTab(c.key)}
                    >
                      {c.label}
                      <span className="wtw__tab-count">{groups[c.key].length}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="wtw__single">{active.label}</p>
              )}

              {hasPrices ? (
                <button type="button" className={"wtw__alert" + (followingPrice ? " is-on" : "")} aria-pressed={followingPrice} data-testid="where-to-watch-price-alert"
                  onClick={() => togglePrice({ type: isTV ? "tv" : "movie", id: target.id, title: state.data?.title || target.title, original_title: state.data?.original, year: state.data?.year })}>
                  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1z" fill="currentColor" /></svg>
                  {followingPrice ? "Ti avviseremo se il prezzo scende" : "Avvisami se il prezzo scende"}
                </button>
              ) : null}

              <ul key={active.key} className="wtw__list" role="tabpanel">
                {list.map((p, i) => {
                  const chips = chipsFor(p.options);
                  const cheapest = hasPrices && (p.options || []).some((o) => o.price && Math.abs(o.price - lowest) < 0.005);
                  const uhdPlan = (p.options || []).some((o) => o.plan && o.quality === "4K");
                  return (
                    <li key={p.id} style={{ "--i": i }}>
                      <a
                        className={"wtw__item" + (cheapest ? " is-cheapest" : "")}
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="where-to-watch-provider"
                      >
                        <span className="wtw__logo">
                          {p.logo ? <img src={p.logo} alt="" loading="lazy" decoding="async" /> : p.name?.charAt(0)}
                        </span>
                        <span className="wtw__info">
                          <span className="wtw__name">{p.name}{cheapest ? <span className="wtw__best">Prezzo più basso</span> : null}</span>
                          {chips.length ? (
                            <span className="wtw__prices">
                              {chips.map((c) => (
                                <span key={c.qualities.join("-")} className={"wtw__price" + (c.price ? "" : " is-plain") + (cheapest && c.price === euro.format(lowest) ? " is-best" : "")}>
                                  {c.qualities.map((q) => <span key={q} className="wtw__q">{q}</span>)}
                                  {c.price ? <span className="wtw__amount">{c.price}</span> : null}
                                </span>
                              ))}
                              {uhdPlan ? <span className="wtw__plan">4K con il piano che lo include</span> : null}
                            </span>
                          ) : (
                            <span className="wtw__note">
                              {priced && !state.data.detailed ? "Prezzo e qualità su " + p.name : active.note}
                            </span>
                          )}
                        </span>
                        <span className="wtw__go" aria-hidden="true"><ArrowIcon /></span>
                        <span className="wtw__sr">(si apre in una nuova scheda)</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </div>

      </div>
    </div>,
    document.body
  );
}
