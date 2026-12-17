// @ts-nocheck
/**
 * «Richiedi un titolo» ordinata e comprensibile subito: una sola azione
 * principale in alto (cerca → scegli → invia), sotto i titoli già
 * richiesti con un chiaro «Sostieni». I lati della pagina (vuoti neri
 * su desktop largo) sono riempiti da colonne di locandine reali del
 * catalogo e dei già richiesti, con glow come in home: decorazione
 * aria-hidden, mai sopra l'azione. Su telefono le locandine diventano
 * una striscia in alto e il contenuto resta arioso in una colonna.
 * Per inviare e sostenere serve l'account; la lista è pubblica.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthModal } from "src/store/authModal";
import {
  apiErrorMessage,
  buildCommunityQuery,
  buildTitleRequestPayload,
  findDuplicateRequest,
  isDuplicateError,
  mediaTypeLabel,
  parseYear,
  posterUrl,
  statusMeta,
  supportActionState,
  supportLabel,
} from "src/utils/titleRequests";
import "./title-request-page.css";

const token = () => {
  try { return localStorage.getItem("user_token") || ""; } catch { return ""; }
};

function Poster({ path, title, large }) {
  const [failed, setFailed] = useState(false);
  const src = posterUrl(path, large ? "w185" : "w154");
  const initials = String(title || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className={"trq__poster" + (large ? " trq__poster--lg" : "")} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : initials}
    </span>
  );
}

function StatusBadge({ status }) {
  const meta = statusMeta(status);
  return (
    <span className="trq__badge" style={{ color: meta.color, borderColor: meta.color + "88", background: meta.color + "1f" }}>
      <span className="trq__dot" style={{ background: meta.color }} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

const HeartIcon = ({ filled }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
    <path d="M12 20.7C6.4 17 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.4 1 4.4 2.5C13 6 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7.1-9 10.8z" />
  </svg>
);

/**
 * Locandine reali per i lati della pagina: prima i già richiesti, poi il
 * catalogo; deduplicate. Nessuna immagine inventata: se non ce ne sono,
 * i lati restano solo glow.
 */
export function railPosters(catalogItems, requestedItems) {
  const seen = new Set();
  const out = [];
  for (const item of [...(requestedItems || []), ...(catalogItems || [])]) {
    const src = posterUrl(item?.poster_path, "w342");
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push(src);
    if (out.length >= 28) break;
  }
  return out;
}

/** Colonna decorativa di locandine sul lato (desktop largo). */
function PosterRail({ posters, side }) {
  if (!posters.length) return null;
  // Ripete le locandine per coprire tutta l'altezza senza buchi.
  const tiles = [];
  while (tiles.length < 14) tiles.push(...posters);
  return (
    <div className={`trq__rail trq__rail--${side}`} aria-hidden="true" data-testid={`title-request-rail-${side}`}>
      <div className="trq__rail-track">
        {tiles.slice(0, 14).map((src, i) => (
          <img key={`${src}-${i}`} src={src} alt="" loading="lazy" decoding="async" />
        ))}
      </div>
    </div>
  );
}

const COMMUNITY_LIMIT = 30;
const DEFAULT_FILTERS = { q: "", status: "open", mediaType: "all", sort: "popular" };

export function Component() {
  const openAuthModal = useAuthModal((s) => s.openModal);
  const [loggedIn, setLoggedIn] = useState(() => Boolean(token()));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState(null); // {tmdbId,type,title,poster_path,year}
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [mediaType, setMediaType] = useState("movie");
  const [note, setNote] = useState("");
  const [mine, setMine] = useState(null); // null = non caricate
  const [mineError, setMineError] = useState("");
  const [sending, setSending] = useState(false);
  const [banner, setBanner] = useState(null); // {kind:'ok'|'warn'|'err', text}
  const searchSeq = useRef(0);
  // Lista pubblica «già richiesti».
  const [community, setCommunity] = useState(null); // null = primo caricamento
  const [communityTotal, setCommunityTotal] = useState(0);
  const [communityPage, setCommunityPage] = useState(1);
  const [manualOpen, setManualOpen] = useState(false);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [supportingId, setSupportingId] = useState(null);
  const [catalogItems, setCatalogItems] = useState([]);
  const [supportError, setSupportError] = useState("");
  const communitySeq = useRef(0);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const loadMine = useCallback(async () => {
    if (!token()) { setMine(null); return; }
    try {
      const res = await fetch("/api/title-requests/mine", {
        headers: { Authorization: `Bearer ${token()}`, Accept: "application/json" },
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { setLoggedIn(false); setMine(null); return; }
      if (!res.ok) throw new Error(apiErrorMessage(data, "Non riesco a caricare le tue richieste."));
      setMine(Array.isArray(data?.items) ? data.items : []);
      setMineError("");
    } catch (err) {
      setMineError(err?.message || "Non riesco a caricare le tue richieste.");
      setMine((prev) => prev ?? []);
    }
  }, []);

  const loadCommunity = useCallback(async (page = 1, append = false) => {
    const seq = ++communitySeq.current;
    setCommunityLoading(true);
    const query = buildCommunityQuery({ ...filtersRef.current, page, limit: COMMUNITY_LIMIT });
    const fetchPage = (withAuth) => fetch(`/api/title-requests?${query}`, {
      headers: {
        Accept: "application/json",
        ...(withAuth && token() ? { Authorization: `Bearer ${token()}` } : {}),
      },
      cache: "no-store",
    });
    try {
      let res = await fetchPage(true);
      // Token scaduto: la lista è pubblica, riprova da ospite.
      if (res.status === 401 && token()) { setLoggedIn(false); res = await fetchPage(false); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(apiErrorMessage(data, "Non riesco a caricare i titoli già richiesti."));
      if (communitySeq.current !== seq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      setCommunity((prev) => {
        if (!append || !prev) return items;
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...items.filter((item) => !seen.has(item.id))];
      });
      setCommunityTotal(Number(data?.total) || items.length);
      setCommunityPage(page);
      setCommunityError("");
    } catch (err) {
      if (communitySeq.current !== seq) return;
      setCommunityError(err?.message || "Non riesco a caricare i titoli già richiesti.");
      setCommunity((prev) => prev ?? []);
    } finally {
      if (communitySeq.current === seq) setCommunityLoading(false);
    }
  }, []);

  useEffect(() => { loadMine(); }, [loadMine]);
  // Locandine reali del catalogo per riempire i lati (come la Premium).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/archive?page=1", { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => { if (!cancelled) setCatalogItems(Array.isArray(data?.items) ? data.items : []); })
      .catch(() => { /* Solo glow ai lati: la pagina funziona uguale. */ });
    return () => { cancelled = true; };
  }, []);
  // Filtri/ricerca della lista pubblica: ricarica (con un attimo di attesa per la ricerca).
  useEffect(() => {
    const timer = window.setTimeout(() => loadCommunity(1), filters.q ? 350 : 0);
    return () => window.clearTimeout(timer);
  }, [filters, loadCommunity]);
  // Dopo l'accesso dalla finestra modale la pagina si aggiorna da sola.
  useEffect(() => {
    const check = () => {
      const now = Boolean(token());
      setLoggedIn((prev) => {
        if (now && !prev) { loadMine(); loadCommunity(1); }
        return now;
      });
    };
    const id = window.setInterval(check, 1500);
    window.addEventListener("focus", check);
    return () => { window.clearInterval(id); window.removeEventListener("focus", check); };
  }, [loadMine, loadCommunity]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearched(false); setSearching(false); return undefined; }
    const seq = ++searchSeq.current;
    setSearching(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/tmdb/search/multi?query=${encodeURIComponent(q)}&language=it-IT&page=1`, {
        signal: controller.signal, headers: { Accept: "application/json" },
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data) => {
          if (searchSeq.current !== seq) return;
          const items = (Array.isArray(data?.results) ? data.results : Array.isArray(data?.items) ? data.items : [])
            .filter((item) => ["movie", "tv"].includes(item.media_type || item.type))
            .slice(0, 8);
          setResults(items);
          setSearched(true);
        })
        .catch(() => { if (searchSeq.current === seq) { setResults([]); setSearched(true); } })
        .finally(() => { if (searchSeq.current === seq) setSearching(false); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  const pick = (result) => {
    const pickedYear = String(result.release_date || result.first_air_date || "").slice(0, 4);
    setSelected({
      tmdbId: result.tmdbId ?? result.id,
      type: result.type || result.media_type || "movie",
      title: result.title || result.name || "",
      poster_path: result.poster_path || null,
      year: /^\d{4}$/.test(pickedYear) ? pickedYear : "",
    });
    setTitle(result.title || result.name || "");
    setYear(/^\d{4}$/.test(pickedYear) ? pickedYear : "");
    setMediaType(result.type || result.media_type || "movie");
    setQuery("");
    setResults([]);
    setSearched(false);
    setManualOpen(false);
    setBanner(null);
  };

  const clearSelected = () => { setSelected(null); setTitle(""); setYear(""); setQuery(""); };
  // Modificare a mano titolo/anno/tipo scollega la scheda TMDB: niente id incoerenti.
  const editTitle = (value) => { setTitle(value); if (selected && value.trim() !== selected.title) setSelected(null); };
  const editYear = (value) => { setYear(value); if (selected && value.trim() !== selected.year) setSelected(null); };
  const editType = (value) => { setMediaType(value); if (selected && value !== selected.type) setSelected(null); };

  const payload = buildTitleRequestPayload({
    title, year, mediaType,
    tmdbId: selected?.tmdbId, posterPath: selected?.poster_path, note,
  });
  const duplicate = loggedIn ? findDuplicateRequest(mine || [], payload) : null;
  const canSend = loggedIn && !sending && payload.title.length >= 2 && !duplicate;
  // Già nella lista pubblica (e non è la mia): meglio sostenerla che duplicarla.
  const communityMatch = !duplicate && payload.title.length >= 2
    ? findDuplicateRequest(community || [], payload)
    : null;
  const alreadyRequested = communityMatch && !communityMatch.is_mine ? communityMatch : null;

  const toggleSupport = async (item) => {
    if (!loggedIn || !token()) { openAuthModal("login"); return; }
    if (supportingId) return;
    setSupportingId(item.id);
    setSupportError("");
    try {
      const res = await fetch(`/api/title-requests/${encodeURIComponent(item.id)}/support`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token()}`, Accept: "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setLoggedIn(false);
        setSupportError("La sessione è scaduta: accedi di nuovo per sostenere questo titolo.");
        openAuthModal("login");
        return;
      }
      if (!res.ok) throw new Error(apiErrorMessage(data, "Sostegno non registrato: riprova tra poco."));
      const updated = data?.item && typeof data.item === "object" ? data.item : data;
      const supported = data?.supported ?? updated.supported ?? updated.supported_by_me;
      setCommunity((prev) => (prev || []).map((row) => (row.id === item.id
        ? { ...row, ...updated, supported_by_me: Boolean(supported) }
        : row)));
    } catch (err) {
      setSupportError(err?.message || "Connessione non riuscita: controlla la rete e riprova.");
    } finally {
      setSupportingId(null);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!loggedIn) { openAuthModal("login"); return; }
    if (payload.title.length < 2) {
      setBanner({ kind: "err", text: "Scrivi il titolo del film o della serie che vuoi richiedere." });
      return;
    }
    if (year.trim() && !parseYear(year)) {
      setBanner({ kind: "err", text: "L'anno non sembra valido: controllalo oppure lascialo vuoto." });
      return;
    }
    if (duplicate) {
      setBanner({ kind: "warn", text: `Hai già richiesto «${duplicate.title}»: la trovi qui sotto tra le tue richieste.` });
      return;
    }
    setSending(true);
    setBanner(null);
    try {
      const res = await fetch("/api/title-requests", {
        method: "POST",
        headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setLoggedIn(false);
        setBanner({ kind: "warn", text: "La sessione è scaduta: accedi di nuovo e rimanda la richiesta." });
        return;
      }
      if (!res.ok) {
        if (isDuplicateError(res.status, data)) {
          setBanner({ kind: "warn", text: apiErrorMessage(data, "Questo titolo è già stato richiesto: non serve richiederlo di nuovo.") });
          loadMine();
        } else {
          setBanner({ kind: "err", text: apiErrorMessage(data, "Invio non riuscito: riprova tra poco.") });
        }
        return;
      }
      const support = Number(data?.item?.support_count || data?.support_count || 0);
      setBanner({
        kind: "ok",
        text: support > 1
          ? `Richiesta inviata! «${payload.title}» era già stato chiesto da altre persone: ora siete in ${support}.`
          : `Richiesta inviata! «${payload.title}» è in attesa: qui sotto segui lo stato.`,
      });
      setSelected(null); setTitle(""); setYear(""); setNote(""); setQuery("");
      loadMine();
      loadCommunity(1);
    } catch {
      setBanner({ kind: "err", text: "Connessione non riuscita: controlla la rete e riprova." });
    } finally {
      setSending(false);
    }
  };

  const manualVisible = manualOpen || (searched && !results.length && !selected);
  const hasTitle = payload.title.length >= 2;
  const sendHint = duplicate
    ? "È già tra le tue richieste qui sotto."
    : alreadyRequested
      ? "È già stato richiesto: sostenerlo è la strada più veloce."
      : selected
        ? "Titolo scelto: invia la richiesta."
        : hasTitle
          ? "Controlla il titolo e invia."
          : "Cerca un titolo e scegli il risultato giusto.";

  const posters = railPosters(catalogItems, [...(community || []), ...(mine || [])]);
  const leftPosters = posters.filter((_, i) => i % 2 === 0);
  const rightPosters = posters.filter((_, i) => i % 2 === 1);

  return (
    <main className="trq" data-testid="title-request-page">
      <div className="trq__ambient" aria-hidden="true" />
      <PosterRail posters={leftPosters.length ? leftPosters : posters} side="left" />
      <PosterRail posters={rightPosters.length ? rightPosters : posters} side="right" />
      <div className="trq__shell">
        <header className="trq__head">
          <p className="trq__kicker">Richiedi un titolo</p>
          <h1>Manca un film o una serie?</h1>
          <p className="trq__lead">Cercalo, scegli il risultato e invia la richiesta.</p>
          {posters.length ? (
            <div className="trq__strip" aria-hidden="true" data-testid="title-request-strip">
              {posters.slice(0, 10).map((src, i) => (
                <img key={`${src}-${i}`} src={src} alt="" loading="lazy" decoding="async" />
              ))}
            </div>
          ) : null}
        </header>

        {/* Unica azione principale: cerca → scegli → invia. */}
        <section className="trq__card" id="nuova-richiesta" aria-label="Nuova richiesta">
          <div className="trq__step-head">
            <span className="trq__step-num" aria-hidden="true">1</span>
            <h2>Cerca e scegli</h2>
          </div>
          <label className="trq__label trq__sr" htmlFor="trq-search">Cerca film o serie TV</label>
          <div className="trq__search">
            <svg className="trq__search-icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
              fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" />
            </svg>
            <input
              id="trq-search" className="trq__input trq__input--search" value={query} autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scrivi il titolo, es. Dune…" data-testid="title-request-search"
            />
            {searching ? <span className="trq__spin" aria-hidden="true" /> : null}
          </div>

          {searched && !searching ? (
            results.length ? (
              <div className="trq__results" data-testid="title-request-results">
                {results.map((result) => {
                  const type = result.type || result.media_type || "movie";
                  const resultYear = String(result.release_date || result.first_air_date || "").slice(0, 4);
                  return (
                    <button
                      type="button" key={`${type}-${result.tmdbId ?? result.id}`} className="trq__result"
                      onClick={() => pick(result)} data-testid={`title-request-result-${result.tmdbId ?? result.id}`}
                    >
                      <Poster path={result.poster_path} title={result.title || result.name} />
                      <span className="trq__result-info">
                        <span className="trq__result-title">{result.title || result.name}</span>
                        <span className="trq__meta">{[resultYear, mediaTypeLabel(type)].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="trq__chip">Scegli</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="trq__empty" data-testid="title-request-no-results">
                Nessun risultato per «{query.trim()}». Scrivilo a mano qui sotto.
              </p>
            )
          ) : null}

          {selected ? (
            <div className="trq__selected" data-testid="title-request-selected">
              <Poster path={selected.poster_path} title={selected.title} large />
              <div className="trq__selected-info">
                <span className="trq__selected-label">Hai scelto</span>
                <strong>{selected.title}</strong>
                <span className="trq__meta">{[selected.year, mediaTypeLabel(selected.type)].filter(Boolean).join(" · ")}</span>
              </div>
              <button type="button" className="trq__clear" onClick={clearSelected} data-testid="title-request-clear-selected">Cambia</button>
            </div>
          ) : null}

          <form onSubmit={submit}>
            {!selected ? (
              <details className="trq__manual" open={manualVisible}
                onToggle={(e) => setManualOpen(e.currentTarget.open)}>
                <summary>Non lo trovi? Scrivilo a mano</summary>
                <div className="trq__row">
                  <div>
                    <label className="trq__label" htmlFor="trq-title">Titolo</label>
                    <input id="trq-title" className="trq__input" value={title} maxLength={200}
                      onChange={(e) => editTitle(e.target.value)} placeholder="Titolo del film o della serie"
                      data-testid="title-request-title" />
                  </div>
                  <div>
                    <label className="trq__label" htmlFor="trq-year">Anno</label>
                    <input id="trq-year" className="trq__input" value={year} inputMode="numeric" maxLength={4}
                      onChange={(e) => editYear(e.target.value.replace(/[^\d]/g, ""))} placeholder="2024"
                      data-testid="title-request-year" />
                  </div>
                </div>
                <span className="trq__label" id="trq-type-label">Tipo</span>
                <div className="trq__segment" role="group" aria-labelledby="trq-type-label">
                  <button type="button" className={mediaType === "movie" ? "is-on" : ""} aria-pressed={mediaType === "movie"}
                    onClick={() => editType("movie")} data-testid="title-request-type-movie">Film</button>
                  <button type="button" className={mediaType === "tv" ? "is-on" : ""} aria-pressed={mediaType === "tv"}
                    onClick={() => editType("tv")} data-testid="title-request-type-tv">Serie TV</button>
                </div>
              </details>
            ) : null}

            {hasTitle ? (
              <details className="trq__note-toggle">
                <summary>Aggiungi una nota (facoltativo)</summary>
                <label className="trq__label trq__sr" htmlFor="trq-note">Note facoltative</label>
                <textarea id="trq-note" className="trq__textarea" value={note} maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Es. stagione 3, in italiano, qualità 4K…" data-testid="title-request-note" />
              </details>
            ) : null}

            {duplicate ? (
              <p className="trq__banner trq__banner--warn" role="status" data-testid="title-request-duplicate">
                Hai già richiesto «{duplicate.title}» ({statusMeta(duplicate.status).label.toLowerCase()}).
              </p>
            ) : null}
            {alreadyRequested ? (
              <div className="trq__banner trq__banner--warn trq__already" role="status" data-testid="title-request-already">
                <span>«{alreadyRequested.title}» è già stato richiesto: {supportLabel(alreadyRequested.support_count).toLowerCase()}.</span>
                <button type="button" className="trq__support-btn trq__support--inline"
                  disabled={supportingId === alreadyRequested.id}
                  aria-pressed={Boolean(alreadyRequested.supported_by_me)}
                  onClick={() => toggleSupport(alreadyRequested)}
                  data-testid="title-request-already-support">
                  <HeartIcon filled={Boolean(alreadyRequested.supported_by_me)} />
                  {alreadyRequested.supported_by_me ? "Sostenuto" : loggedIn ? "Sostieni" : "Accedi e sostieni"}
                </button>
              </div>
            ) : null}
            {banner ? (
              <p className={`trq__banner trq__banner--${banner.kind}`} role="status" data-testid="title-request-banner">{banner.text}</p>
            ) : null}

            <div className="trq__send">
              <div className="trq__step-head trq__step-head--send">
                <span className="trq__step-num" aria-hidden="true">2</span>
                <div>
                  <h2>Invia</h2>
                  <p className="trq__send-hint" aria-live="polite">{sendHint}</p>
                </div>
              </div>
              {loggedIn ? (
                <button type="submit" className="trq__submit" disabled={!canSend} data-testid="title-request-submit">
                  {sending ? "Invio in corso…" : "Invia la richiesta"}
                </button>
              ) : (
                <button type="button" className="trq__submit" onClick={() => openAuthModal("login")} data-testid="title-request-login">
                  Accedi per inviare
                </button>
              )}
            </div>
          </form>
        </section>

        {loggedIn && (mine === null || mineError || mine.length > 0) ? (
          <section className="trq__mine-section" aria-label="Le mie richieste">
            <div className="trq__section-head">
              <h2>Le mie richieste</h2>
              {mine?.length ? <span className="trq__count">{mine.length === 1 ? "1 richiesta" : `${mine.length} richieste`}</span> : null}
            </div>
            {mine === null ? (
              <p className="trq__empty">Caricamento…</p>
            ) : mineError && !mine.length ? (
              <div className="trq__banner trq__banner--err" role="alert">
                {mineError}{" "}
                <button type="button" className="trq__retry" onClick={loadMine}>Riprova</button>
              </div>
            ) : (
              <div className="trq__mine" data-testid="title-request-mine">
                {mine.map((item) => (
                  <article key={item.id} className="trq__mine-item" data-testid={`title-request-mine-${item.id}`}>
                    <Poster path={item.poster_path} title={item.title} large />
                    <div className="trq__mine-info">
                      <div className="trq__mine-top">
                        <span className="trq__mine-title">{item.title}</span>
                        <StatusBadge status={item.status} />
                      </div>
                      <span className="trq__meta">{[item.year, mediaTypeLabel(item.media_type)].filter(Boolean).join(" · ")}</span>
                      <p className="trq__support-line">
                        <HeartIcon filled={Number(item.support_count || 0) > 0} /> {supportLabel(item.support_count)}
                      </p>
                      {item.public_note ? <p className="trq__note">{item.public_note}</p> : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        <section className="trq__community" id="gia-richiesti" aria-label="Titoli già richiesti">
          <div className="trq__section-head">
            <div>
              <h2>Già richiesti</h2>
              <p className="trq__hint">Sostieni i titoli che vuoi anche tu: i più sostenuti salgono in cima.</p>
            </div>
            {community !== null && !communityError ? (
              <span className="trq__count" aria-live="polite" data-testid="title-request-community-count">
                {communityTotal === 1 ? "1 titolo" : `${communityTotal} titoli`}
              </span>
            ) : null}
          </div>

          <div className="trq__toolbar">
            <div className="trq__segment trq__segment--status" role="group" aria-label="Quali richieste mostrare">
              <button type="button" className={filters.status === "open" ? "is-on" : ""}
                aria-pressed={filters.status === "open"}
                onClick={() => setFilters((f) => ({ ...f, status: "open" }))}
                data-testid="title-request-community-open">Da sostenere</button>
              <button type="button" className={filters.status === "added" ? "is-on" : ""}
                aria-pressed={filters.status === "added"}
                onClick={() => setFilters((f) => ({ ...f, status: "added" }))}
                data-testid="title-request-community-added">In catalogo</button>
            </div>
            <div className="trq__toolbar-search">
              <label className="trq__label trq__sr" htmlFor="trq-community-q">Cerca tra i già richiesti</label>
              <input id="trq-community-q" className="trq__input" value={filters.q} autoComplete="off"
                onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                placeholder="Cerca tra i già richiesti…" data-testid="title-request-community-search" />
            </div>
            <div className="trq__toolbar-sort">
              <label className="trq__label trq__sr" htmlFor="trq-community-sort">Ordina per</label>
              <select id="trq-community-sort" className="trq__select" value={filters.sort}
                onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
                data-testid="title-request-community-sort">
                <option value="popular">Più sostenuti</option>
                <option value="recent">Più recenti</option>
                <option value="title">Titolo A–Z</option>
              </select>
            </div>
          </div>

          {supportError ? (
            <p className="trq__banner trq__banner--err" role="alert" data-testid="title-request-support-error">{supportError}</p>
          ) : null}

          {community === null ? (
            <div className="trq__skeletons" aria-label="Caricamento titoli già richiesti" data-testid="title-request-community-loading">
              {[0, 1, 2, 3].map((i) => <span key={i} className="trq__skeleton" aria-hidden="true" />)}
            </div>
          ) : communityError && !community.length ? (
            <div className="trq__empty trq__empty--box" role="alert" data-testid="title-request-community-error">
              <p>{communityError}</p>
              <button type="button" className="trq__retry" onClick={() => loadCommunity(1)}>Riprova</button>
            </div>
          ) : !community.length ? (
            <div className="trq__empty trq__empty--box" data-testid="title-request-community-empty">
              {filters.q || filters.status !== "open" ? (
                <>
                  <p>Nessun titolo qui{ filters.q ? ` per «${filters.q}»` : ""}.</p>
                  <button type="button" className="trq__retry" onClick={() => setFilters(DEFAULT_FILTERS)}>
                    Mostra quelli da sostenere
                  </button>
                </>
              ) : (
                <p>Ancora nessuna richiesta: cerca un titolo qui sopra e invia la prima.</p>
              )}
            </div>
          ) : (
            <>
              <div className={"trq__community-grid" + (communityLoading ? " is-loading" : "")}
                data-count={community.length}
                data-testid="title-request-community" aria-busy={communityLoading}>
                {community.map((item) => {
                  const action = supportActionState(item, loggedIn);
                  const support = Number(item.support_count || 0);
                  const busy = supportingId === item.id;
                  return (
                    <article key={item.id} className="trq__community-item" data-testid={`title-request-community-${item.id}`}>
                      <Poster path={item.poster_path} title={item.title} large />
                      <div className="trq__community-info">
                        <div className="trq__mine-top">
                          <span className="trq__mine-title">{item.title}</span>
                          <StatusBadge status={item.status} />
                        </div>
                        <span className="trq__meta">{[item.year, mediaTypeLabel(item.media_type)].filter(Boolean).join(" · ")}</span>
                        <p className="trq__support-line">
                          <HeartIcon filled={support > 0} /> {supportLabel(support)}
                        </p>
                        {item.public_note ? <p className="trq__note">{item.public_note}</p> : null}
                        <div className="trq__community-action">
                          {action === "mine" ? (
                            <span className="trq__mine-tag">La tua richiesta</span>
                          ) : action === "closed" ? (
                            <span className="trq__mine-tag">
                              {item.status === "added" ? "Già in catalogo" : "Richiesta chiusa"}
                            </span>
                          ) : (
                            <button type="button"
                              className={"trq__support-btn" + (action === "supported" ? " is-on" : "")}
                              disabled={busy}
                              aria-pressed={action === "supported"}
                              aria-label={action === "supported"
                                ? `Ritira il sostegno a ${item.title}`
                                : `Sostieni ${item.title}`}
                              onClick={() => toggleSupport(item)}
                              data-testid={`title-request-support-${item.id}`}>
                              <HeartIcon filled={action === "supported"} />
                              {busy ? "Un attimo…"
                                : action === "supported" ? "Sostenuto"
                                : action === "login" ? "Accedi e sostieni" : "Sostieni"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              {community.length < communityTotal ? (
                <button type="button" className="trq__more" disabled={communityLoading}
                  onClick={() => loadCommunity(communityPage + 1, true)}
                  data-testid="title-request-community-more">
                  {communityLoading ? "Caricamento…" : `Mostra altri titoli (${community.length} di ${communityTotal})`}
                </button>
              ) : null}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

export default Component;
