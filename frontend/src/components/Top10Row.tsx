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
import { MEDIA_TYPE } from "src/types/Common";
import "./top10-row.css";

function keyOf(item) {
  const id = item?.id || item?.tmdbId || item?.tmdb_id;
  if (!id) return "";
  return (item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie") + "-" + id;
}

/** Rispetto a ieri: ▲ salito, ▼ sceso, = stessa posizione, «Nuovo» se ieri non c'era. */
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
      {trend.dir === "up" ? <><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2l4.5 6h-9z" /></svg>{trend.by}</> : null}
      {trend.dir === "down" ? <><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10L1.5 4h9z" /></svg>{trend.by}</> : null}
      {trend.dir === "same" ? "=" : null}
      {trend.dir === "new" ? "Nuovo" : null}
    </span>
  );
}

export default function Top10Row({ title, items }) {
  const trackRef = useRef(null);
  const phone = useMediaQuery("(max-width:899px)");
  const [scrolling, setScrolling] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });
  const timer = useRef(0);

  const list = useMemo(() => {
    const seen = new Set();
    return (items || []).filter((item) => {
      const key = keyOf(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 10);
  }, [items]);

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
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
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  if (!list.length) return null;

  return (
    <section className="t10" data-testid="top10-slider" aria-label={title}>
      <h2 className="t10__title">{title}</h2>
      <div className="t10__rail">
        {!phone && !edges.start ? (
          <button type="button" className="t10__arrow t10__arrow--prev" aria-label="Indietro" onClick={() => move(-1)}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        ) : null}
        <ol className="t10__track" ref={trackRef} onScroll={onScroll}>
          {list.map((item, index) => {
            const mediaType = item?.type === "tv" || item?.media_type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie;
            return (
              <li className={"t10__item" + (index === 9 ? " is-ten" : "")} key={keyOf(item)}>
                <span className="t10__num" aria-hidden="true">{index + 1}</span>
                <Trend trend={item?.trend} />
                <div className="t10__poster">
                  <VideoItemWithHover video={item} mediaType={mediaType} watch={item?.watch} suppressHover={phone || scrolling} />
                </div>
              </li>
            );
          })}
        </ol>
        {!phone && !edges.end ? (
          <button type="button" className="t10__arrow t10__arrow--next" aria-label="Avanti" onClick={() => move(1)}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        ) : null}
      </div>
    </section>
  );
}
