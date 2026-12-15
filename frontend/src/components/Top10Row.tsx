// @ts-nocheck
/**
 * Top 10 in Italia: numeri grandi stile Netflix accanto alla locandina.
 * Stessa fila a scorrimento nativo su telefono e computer (si trascina col dito, con il
 * trackpad o con le frecce); l'anteprima al passaggio del mouse si chiude mentre si scorre,
 * così non resta indietro rispetto alla locandina.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useMediaQuery from "@mui/material/useMediaQuery";
import VideoItemWithHover from "src/components/VideoItemWithHover";
import useArtworkBatch from "src/hooks/useArtworkBatch";
import { MEDIA_TYPE } from "src/types/Common";
import "./top10-row.css";

function keyOf(item) {
  const id = item?.id || item?.tmdbId || item?.tmdb_id;
  if (!id) return "";
  return (item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie") + "-" + id;
}

/** Rispetto a ieri: freccia piena su/giù, barre per stabile, «Nuovo» se ieri non c'era. */
function Trend({ trend }) {
  if (!trend?.dir) return null;
  const label = {
    up: `Salito di ${trend.by} ${trend.by === 1 ? "posizione" : "posizioni"} rispetto a ieri`,
    down: `Sceso di ${trend.by} ${trend.by === 1 ? "posizione" : "posizioni"} rispetto a ieri`,
    same: "Stessa posizione di ieri",
    new: "Nuovo in classifica oggi",
  }[trend.dir];
  return (
    <span className={"t10__trend is-" + trend.dir} title={label} aria-label={label}>
      {trend.dir === "up" ? (
        <>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.4 14.2 8h-3.7v6.6h-5V8H1.8Z" /></svg>
          <span className="t10__trend-value">{trend.by}</span>
        </>
      ) : null}
      {trend.dir === "down" ? (
        <>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 14.6-6.2-6.6h3.7V1.4h5V8h3.7Z" /></svg>
          <span className="t10__trend-value">{trend.by}</span>
        </>
      ) : null}
      {trend.dir === "same" ? (
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="4.6" width="12" height="2.8" rx="1.4" /><rect x="2" y="8.6" width="12" height="2.8" rx="1.4" /></svg>
      ) : null}
      {trend.dir === "new" ? (
        <>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2 9.6 6.4 14.8 8 9.6 9.6 8 14.8 6.4 9.6 1.2 8 6.4 6.4Z" /></svg>
          <span className="t10__trend-value">Nuovo</span>
        </>
      ) : null}
    </span>
  );
}

export default function Top10Row({ title, items }) {
  const trackRef = useRef(null);
  const phone = useMediaQuery("(max-width:899px)");
  const [scrolling, setScrolling] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });
  const timer = useRef(0);

  const ranked = useMemo(() => {
    const seen = new Set();
    return (items || []).filter((item) => {
      const key = keyOf(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 10).map((item, index) => ({ item, rank: index + 1 }));
  }, [items]);

  // Solo titoli con locandina pronta: niente numeri con il buco accanto.
  // In caricamento skeleton, a caricamento finito senza card la sezione sparisce.
  const artwork = useArtworkBatch(ranked.map(({ item }) => item), ranked.length > 0);
  const list = useMemo(
    () => ranked.filter(({ item }) => artwork.isReady(item, "poster")),
    [ranked, artwork]
  );
  // Scadenza skeleton (10 s): poi errore compatto con riprova, mai eterno.
  const [skeletonExpired, setSkeletonExpired] = useState(false);
  useEffect(() => { setSkeletonExpired(false); }, [title, ranked.length]);
  const waitingRaw = list.length < 1 && artwork.isFetching;
  useEffect(() => {
    if (!waitingRaw || skeletonExpired) return undefined;
    const timer = window.setTimeout(() => setSkeletonExpired(true), 10000);
    return () => window.clearTimeout(timer);
  }, [waitingRaw, skeletonExpired]);
  const waitingForCards = waitingRaw && !skeletonExpired;

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => { window.clearTimeout(timer.current); window.removeEventListener("resize", measure); };
  }, [measure, list.length]);

  const onScroll = () => {
    setScrolling(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setScrolling(false), 180);
    measure();
  };

  const move = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    onScroll();
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  // Top 10 sempre visibile con almeno 1 titolo reale (v2.40.0): si riempie
  // man mano che arrivano contenuti. Vuota del tutto = niente sezione.
  if (ranked.length < 1) return null;
  if (list.length < 1 && !waitingForCards) {
    if (!list.length && (artwork.error || skeletonExpired)) {
      return (
        <section className="t10" data-testid="top10-error" aria-label={title}>
          <div className="rank-head"><h2 className="t10__title">{title}</h2></div>
          <p style={{ margin: "0 4% 18px", color: "rgba(255,255,255,.65)", fontSize: 14 }}>
            Non riusciamo a caricare la classifica.{" "}
            <button
              type="button"
              onClick={() => { setSkeletonExpired(false); artwork.refetch?.(); }}
              style={{ background: "rgba(255,255,255,.1)", color: "#fff", border: "1px solid rgba(255,255,255,.25)", borderRadius: 999, padding: "6px 14px", fontWeight: 700, cursor: "pointer" }}
            >
              Riprova
            </button>
          </p>
        </section>
      );
    }
    return null;
  }
  if (waitingForCards) {
    return (
      <section className="t10" data-testid="top10-slider" aria-label={title} aria-busy="true">
        <div className="rank-head"><h2 className="t10__title">{title}</h2></div>
        <div className="t10__rail">
          <div className="t10__track" aria-hidden="true">
            {ranked.slice(0, 5).map(({ item, rank }) => (
              <div className="t10__item" key={keyOf(item)}>
                <span className="t10__num">{rank}</span>
                <div className="t10__poster t10__poster--ghost" />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="t10" data-testid="top10-slider" aria-label={title}>
      <div className="rank-head">
        <h2 className="t10__title">{title}</h2>
        {!phone && !(edges.start && edges.end) && <div className="lh-island rank-controls">
          {[-1,1].map(dir => <button key={dir} type="button" aria-label={dir < 0 ? "Indietro" : "Avanti"}
            disabled={dir < 0 ? edges.start : edges.end} onClick={() => move(dir)}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>)}
        </div>}
      </div>
      <div className="t10__rail">

        <ol className="t10__track" ref={trackRef} onScroll={onScroll}>
          {list.map(({ item, rank }) => {
            const mediaType = item?.type === "tv" || item?.media_type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie;
            return (
              <li className={"t10__item" + (rank === 10 ? " is-ten" : "")} key={keyOf(item)}>
                <span className="t10__num" aria-hidden="true">{rank}</span>
                <Trend trend={item?.trend} />
                <div className="t10__poster">
                  <VideoItemWithHover video={item} mediaType={mediaType} watch={item?.watch} suppressHover={phone || scrolling} caption={false} />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
