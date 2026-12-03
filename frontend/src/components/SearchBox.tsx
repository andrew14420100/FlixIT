// @ts-nocheck
import { filterAvailableAsync } from "src/hooks/useAvailability";
import { useUserFeatures, requestProviders, providersOf, onProviders, keyOf as platformKey } from "src/store/userFeatures";
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CircularProgress from "@mui/material/CircularProgress";
import SearchIcon from "@mui/icons-material/Search";
import CloseIcon from "@mui/icons-material/Close";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import MovieIcon from "@mui/icons-material/Movie";
import TvIcon from "@mui/icons-material/Tv";

const TMDB_API = "https://api.themoviedb.org/3";
const TMDB_KEY = "4f153630f8d7e92d542dde3a38fbddf2";
const SEARCH_CACHE_MS = 5 * 60 * 1000;
const searchCache = new Map<string, { at: number; items: any[] }>();

function normalizedQuery(value: string) {
  return String(value || "").trim().toLocaleLowerCase("it-IT");
}

export default function SearchBox() {
  // «Le mie piattaforme»: i titoli sui miei abbonamenti in cima, con il nome della piattaforma.
  const myPlatforms = useUserFeatures((st) => st.platforms);
  const [, providersTick] = useState(0);
  useEffect(() => onProviders(() => providersTick((n) => n + 1)), []);
  const mineFor = (result) => {
    if (!myPlatforms.length) return "";
    const key = platformKey(result.media_type || result.type, result.id);
    const names = providersOf(key);
    if (!names) { requestProviders([key]); return ""; }
    return names.find((name) => myPlatforms.includes(name)) || "";
  };
  const sortMine = (list) => (myPlatforms.length ? [...list].sort((a, b) => (mineFor(b) ? 1 : 0) - (mineFor(a) ? 1 : 0)) : list);

  const navigate = useNavigate();
  const isMobile = useMediaQuery("(max-width:899px)");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("all");
  const inputRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    const key = normalizedQuery(query);
    if (key.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    let alive = true;
    const controller = new AbortController();
    const hit = searchCache.get(key);
    if (hit && Date.now() - hit.at < SEARCH_CACHE_MS) {
      setResults(hit.items);
      setLoading(false);
      return () => controller.abort();
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`${TMDB_API}/search/multi?api_key=${TMDB_KEY}&query=${encodeURIComponent(key)}&language=it-IT&page=1`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!res.ok || !alive) return;
        const data = await res.json();
        const candidates = (data.results || [])
          .filter((item) => item.media_type === "movie" || item.media_type === "tv")
          .slice(0, 35);
        const available = (await filterAvailableAsync(candidates)).slice(0, 20);
        if (!alive) return;
        searchCache.set(key, { at: Date.now(), items: available });
        if (searchCache.size > 60) {
          const oldest = [...searchCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 20);
          oldest.forEach(([cacheKey]) => searchCache.delete(cacheKey));
        }
        setResults(available);
      } catch (error: any) {
        if (error?.name !== "AbortError" && alive) setResults([]);
      } finally {
        if (alive) setLoading(false);
      }
    }, 320);

    return () => {
      alive = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const handler = (event) => {
      if (containerRef.current && event.target instanceof Node && !containerRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, []);

  useEffect(() => {
    if (!isMobile) return;
    const handler = () => setOpen(true);
    window.addEventListener("flixit-open-search", handler);
    return () => window.removeEventListener("flixit-open-search", handler);
  }, [isMobile]);

  // Telefono: con la ricerca aperta l'intestazione lascia spazio al campo.
  useEffect(() => {
    if (!isMobile) return undefined;
    document.documentElement.classList.toggle("dg-search-open", open);
    return () => document.documentElement.classList.remove("dg-search-open");
  }, [isMobile, open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (isMobile) return undefined;
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && String(event.key).toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobile]);

  const visible = results.filter((result) => tab === "all" || result.media_type === tab);
  const openResult = (result) => {
    navigate(`/browse/${result.media_type}/${result.id}`);
    setQuery("");
    setOpen(false);
  };

  const closeOrClear = (event) => {
    event.stopPropagation();
    if (query) {
      setQuery("");
      setResults([]);
      inputRef.current?.focus();
    } else {
      setOpen(false);
    }
  };
  const trimmed = query.trim();

  return (
    <div
      ref={containerRef}
      className={"lh-search" + (open ? " is-open" : "") + (isMobile ? " lh-search--phone" : "")}
      data-testid={isMobile ? "search-glass" : "search-box"}
    >
      <div className="lh-search__field" onClick={() => { if (!open) setOpen(true); }}>
        <button
          type="button"
          className="lh-search__icon"
          aria-label="Cerca"
          aria-expanded={open}
          data-testid="search-open"
          onClick={(event) => { event.stopPropagation(); if (open) inputRef.current?.focus(); else setOpen(true); }}
        >
          <SearchRoundedIcon />
        </button>
        <input
          ref={inputRef}
          className="lh-search__input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && visible[0]) openResult(visible[0]); }}
          placeholder="Film, serie TV…"
          aria-label="Cerca film e serie TV"
          tabIndex={open ? 0 : -1}
          data-testid="search-input"
        />
        {loading ? <CircularProgress size={15} className="lh-search__spin" sx={{ color: "#fff" }} /> : null}
        {open ? (
          <button type="button" className="lh-search__clear" aria-label={query ? "Cancella la ricerca" : "Chiudi la ricerca"} onClick={closeOrClear} data-testid="search-close">
            <CloseRoundedIcon />
          </button>
        ) : null}
      </div>
      {open && trimmed.length >= 2 && (visible.length > 0 || !loading) ? (
        <div className="lh-search__results" data-testid="search-results">
          {visible.length ? sortMine(visible).slice(0, 8).map((result) => {
            const date = result.release_date || result.first_air_date || "";
            const mine = mineFor(result);
            return (
              <button type="button" key={result.media_type + "-" + result.id} className="lh-search__item" onClick={() => openResult(result)} data-testid={"search-result-" + result.id}>
                <span className="lh-search__poster">
                  {result.poster_path ? <img src={"https://image.tmdb.org/t/p/w154" + result.poster_path} alt="" loading="lazy" decoding="async" /> : null}
                </span>
                <span className="lh-search__info">
                  <span className="lh-search__title">{result.title || result.name}</span>
                  <span className="lh-search__meta">{(result.media_type === "movie" ? "Film" : "Serie TV") + (date ? " · " + date.slice(0, 4) : "")}
                    {mine ? <span className="lh-search__mine"> · Nel tuo {mine}</span> : null}</span>
                </span>
              </button>
            );
          }) : <div className="lh-search__empty">{"Nessun risultato per “" + trimmed + "”"}</div>}
        </div>
      ) : null}
    </div>
  );
}
