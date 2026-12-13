// @ts-nocheck
/**
 * «Continua a guardare»: card 16:9 in vetro scuro con backdrop, play evidente,
 * avanzamento e rimozione discreta. Il click riprende dal punto salvato
 * (stessa rotta /watch usata finora, con stagione/episodio per le serie).
 * Se non c'è nulla da riprendere la sezione non esiste proprio.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import useArtworkBatch from "src/hooks/useArtworkBatch";
import { MAIN_PATH } from "src/constant";
import "./continue-watching.css";

function tmdbUrl(value, size) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (raw.startsWith("/")) return `https://image.tmdb.org/t/p/${size}${raw}`;
  const sized = raw.replace(
    /^(https:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|original)(\/.+)$/i,
    `$1${size}$3`
  );
  return /^https?:\/\//i.test(sized) ? sized : null;
}

function unique(values) {
  const seen = new Set();
  return values.filter((value) => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function remainingLabel(progress, duration) {
  const left = Math.max(0, Number(duration || 0) - Number(progress || 0));
  if (!left) return "";
  const minutes = Math.max(1, Math.ceil(left / 60));
  if (minutes < 60) return `${minutes} min rimasti`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")} min rimasti` : `${hours} h rimaste`;
}

function ContinueCard({ item, artwork }) {
  const navigate = useNavigate();
  const [candidate, setCandidate] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
  const id = item?.tmdbId || item?.tmdb_id || item?.id;
  const title = item?.title || item?.name || "Senza titolo";
  const watch = item?.watch || {};
  const percent = Math.max(0, Math.min(100, Number(watch.percent || 0)));
  const href = `/${MAIN_PATH.watch}/${type}/${id}${
    type === "tv" ? `?s=${watch.season || 1}&e=${watch.episode || 1}` : ""
  }`;

  const resolved = artwork?.getResolved?.(item) || {};
  const candidates = useMemo(
    () =>
      unique([
        tmdbUrl(resolved.backdrop_path || resolved.backdrop_url || resolved.titled_backdrop_path, "w780"),
        tmdbUrl(item?.backdrop_path, "w780"),
        tmdbUrl(resolved.poster_path || resolved.poster_url || resolved.poster, "w500"),
        tmdbUrl(item?.poster_path, "w500"),
      ]),
    [resolved.backdrop_path, resolved.backdrop_url, resolved.titled_backdrop_path,
     resolved.poster_path, resolved.poster_url, resolved.poster,
     item?.backdrop_path, item?.poster_path]
  );
  const candidatesKey = candidates.join("|");
  useEffect(() => {
    setCandidate(0);
    setLoaded(false);
  }, [candidatesKey]);
  const src = candidates[candidate] || null;

  const year = String(item?.year || item?.release_date || item?.first_air_date || "").slice(0, 4);
  const meta =
    type === "tv" && watch.season && watch.episode
      ? `Stagione ${watch.season} · Episodio ${watch.episode}`
      : year && /^\d{4}$/.test(year)
        ? year
        : type === "tv"
          ? "Serie TV"
          : "Film";
  const remaining = remainingLabel(watch.progress, watch.duration);

  const resume = (event) => {
    event.preventDefault();
    window.scrollTo(0, 0);
    navigate(href);
  };

  return (
    <article className="cw-card" role="listitem">
      <a
        className="cw-card__link"
        href={href}
        onClick={resume}
        aria-label={`Riprendi ${title}${meta ? `, ${meta}` : ""}${remaining ? `, ${remaining}` : ""}`}
      >
        <span className="cw-card__media">
          {src ? (
            <img
              className={"cw-card__img" + (loaded ? " is-loaded" : "")}
              src={src}
              alt=""
              width={780}
              height={439}
              loading="lazy"
              decoding="async"
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => {
                setLoaded(false);
                setCandidate((value) => value + 1);
              }}
            />
          ) : (
            <span className="cw-card__fallback" aria-hidden="true">
              <span>{title}</span>
            </span>
          )}
          <span className="cw-card__shade" aria-hidden="true" />
          <span className="cw-card__play" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
          </span>
          <span className="cw-card__info">
            <span className="cw-card__title">{title}</span>
            <span className="cw-card__meta">
              {meta}
              {remaining ? <span className="cw-card__dot" aria-hidden="true" /> : null}
              {remaining}
              {percent > 0 ? (
                <>
                  <span className="cw-card__dot" aria-hidden="true" />
                  {Math.round(percent)}%
                </>
              ) : null}
            </span>
          </span>
          {percent > 0 ? (
            <span
              className="cw-card__progress"
              role="progressbar"
              aria-label={`Avanzamento di ${title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
            >
              <span style={{ width: `${percent}%` }} />
            </span>
          ) : null}
        </span>
      </a>
      {watch.onRemove ? (
        <button
          type="button"
          className="cw-card__remove"
          aria-label={`Rimuovi ${title} da Continua a guardare`}
          title="Rimuovi da Continua a guardare"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            watch.onRemove();
          }}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
               strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      ) : null}
    </article>
  );
}

export default function ContinueWatchingRow({ title, items }) {
  const trackRef = useRef(null);
  const list = useMemo(() => (items || []).filter(Boolean), [items]);
  const artwork = useArtworkBatch(list, list.length > 0);

  if (!list.length) return null;

  const scrollByPage = (dir) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section id="continua" className="cw" data-testid="continue-watching-row" aria-label={title}>
      <div className="cw__head">
        <h2 className="cw__title">{title}</h2>
        <div className="cw__arrows">
          {[-1, 1].map((dir) => (
            <button
              key={dir}
              type="button"
              className="cw__arrow"
              aria-label={dir < 0 ? "Indietro" : "Avanti"}
              onClick={() => scrollByPage(dir)}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
                  fill="none" stroke="currentColor" strokeWidth="2.2"
                  strokeLinecap="round" strokeLinejoin="round"
                />
              </svg>
            </button>
          ))}
        </div>
      </div>
      <div className="cw__track" role="list" ref={trackRef}>
        {list.map((item, index) => (
          <ContinueCard
            key={`${item?.type || item?.media_type || "movie"}-${item?.tmdbId || item?.id || index}`}
            item={item}
            artwork={artwork}
          />
        ))}
      </div>
    </section>
  );
}
