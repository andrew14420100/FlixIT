// @ts-nocheck
/**
 * «Richiedi un titolo»: come funziona, statistiche reali, nuova richiesta
 * (cerca su TMDB oppure a mano; serve l'account), le mie richieste e la
 * lista pubblica «già richiesti» con sostegni — visibile anche agli ospiti,
 * per sostenere serve l'accesso.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthModal } from "src/store/authModal";
import {
  TITLE_REQUEST_STATUSES,
  apiErrorMessage,
  buildCommunityQuery,
  buildTitleRequestPayload,
  findDuplicateRequest,
  isDuplicateError,
  mediaTypeLabel,
  normalizeTitleRequestStats,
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

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
};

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
  // Lista pubblica «già richiesti» + statistiche.
  const [community, setCommunity] = useState(null); // null = primo caricamento
  const [communityTotal, setCommunityTotal] = useState(0);
  const [communityPage, setCommunityPage] = useState(1);
  const [stats, setStats] = useState(null);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [supportingId, setSupportingId] = useState(null);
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
      const nextStats = normalizeTitleRequestStats(data);
      if (nextStats) setStats(nextStats);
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
            .slice(0, 12);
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
    setBanner(null);
  };

  const clearSelected = () => setSelected(null);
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
      setStats((prev) => (prev
        ? { ...prev, totalSupport: Math.max(0, prev.totalSupport + (supported ? 1 : -1)) }
        : prev));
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

  return (
    <main className="trq" data-testid="title-request-page">
      <div className="trq__wrap">
        <p className="trq__kicker">Richiedi un titolo</p>
        <h1>Non trovi un film o una serie?</h1>
        <p className="trq__lead">
          Richiedilo in pochi secondi, oppure sostieni un titolo già chiesto da qualcun altro:
          più persone lo vogliono, più in alto sale nella lista che controlliamo per i nuovi arrivi.
          Qui segui ogni richiesta dalla presa in carico all'aggiunta in catalogo.
        </p>
        <div className="trq__hero-actions">
          <a className="trq__cta trq__cta--primary" href="#nuova-richiesta">Richiedi un titolo</a>
          <a className="trq__cta" href="#gia-richiesti">Vedi i già richiesti</a>
        </div>

        {stats ? (
          <div className="trq__stats" data-testid="title-request-stats" aria-label="Statistiche delle richieste">
            <div className="trq__stat"><strong>{stats.open}</strong><span>Richieste aperte</span></div>
            <div className="trq__stat"><strong>{stats.inProgress}</strong><span>Accettate o in lavorazione</span></div>
            <div className="trq__stat"><strong>{stats.added}</strong><span>Già aggiunte al catalogo</span></div>
            <div className="trq__stat"><strong>{stats.totalSupport}</strong><span>Sostegni della community</span></div>
          </div>
        ) : null}

        <div className="trq__info-grid">
          <section className="trq__card trq__info" aria-label="Come funziona">
            <h2>Come funziona</h2>
            <ol className="trq__steps">
              <li>
                <span className="trq__step-num" aria-hidden="true">1</span>
                <div><strong>Controlla i già richiesti</strong>
                  <p>Se il titolo c'è già, sostienilo con un clic invece di duplicarlo: conta di più.</p></div>
              </li>
              <li>
                <span className="trq__step-num" aria-hidden="true">2</span>
                <div><strong>Richiedi o sostieni</strong>
                  <p>Cerca film o serie, aggiungi una nota se serve (stagione, lingua, qualità) e invia. Serve un account, così segui lo stato e ricevi la notifica quando arriva.</p></div>
              </li>
              <li>
                <span className="trq__step-num" aria-hidden="true">3</span>
                <div><strong>Segui lo stato</strong>
                  <p>Da «In attesa» ad «Aggiunta»: lo stato si aggiorna qui e nella campanella delle notifiche.</p></div>
              </li>
            </ol>
            <p className="trq__times">
              <strong>Tempi:</strong> non promettiamo una data: dipende da disponibilità e qualità del titolo.
              Le richieste più sostenute e quelle accettate vengono lavorate prima; se qualcosa non è
              possibile, lo stato «Non accolta» lo dice chiaramente, con una nota quando c'è.
            </p>
          </section>

          <section className="trq__card trq__info" aria-label="Cosa significano gli stati">
            <h2>Cosa significano gli stati</h2>
            <ul className="trq__legend">
              {TITLE_REQUEST_STATUSES.map((status) => (
                <li key={status.key}>
                  <StatusBadge status={status.key} />
                  <span>{status.description}</span>
                  {stats ? <em>{stats.counts[status.key]}</em> : null}
                </li>
              ))}
            </ul>
            <p className="trq__hint trq__hint--flush">
              Puoi sostenere le richieste aperte (in attesa, accettate, in lavorazione) e ritirare
              il sostegno quando vuoi, sempre da questa pagina.
            </p>
          </section>
        </div>

        <div className="trq__grid" id="nuova-richiesta">
          <section className="trq__card" aria-label="Nuova richiesta">
            <h2>Nuova richiesta</h2>
            <p className="trq__hint">Cerca il titolo per collegare locandina e dati giusti, oppure scrivilo a mano se non compare.</p>

            <label className="trq__label" htmlFor="trq-search">Cerca film o serie TV</label>
            <div className="trq__search">
              <input
                id="trq-search" className="trq__input" value={query} autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Es. Dune, Breaking Bad…" data-testid="title-request-search"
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
                        <span className="trq__chip">{type === "tv" ? "Serie" : "Film"}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="trq__empty" data-testid="title-request-no-results">
                  Nessun risultato per «{query.trim()}»: scrivi il titolo a mano qui sotto.
                </p>
              )
            ) : null}

            {selected ? (
              <div className="trq__selected" data-testid="title-request-selected">
                <Poster path={selected.poster_path} title={selected.title} large />
                <div className="trq__selected-info">
                  <strong>{selected.title}</strong>
                  <span className="trq__meta">{[selected.year, mediaTypeLabel(selected.type)].filter(Boolean).join(" · ")}</span>
                </div>
                <button type="button" className="trq__clear" onClick={clearSelected} data-testid="title-request-clear-selected">Cambia</button>
              </div>
            ) : null}

            <form onSubmit={submit}>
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

              <label className="trq__label" htmlFor="trq-note">Note (facoltative)</label>
              <textarea id="trq-note" className="trq__textarea" value={note} maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Es. stagione 3, in italiano, qualità 4K…" data-testid="title-request-note" />

              {duplicate ? (
                <p className="trq__banner trq__banner--warn" role="status" data-testid="title-request-duplicate">
                  Hai già richiesto «{duplicate.title}» ({statusMeta(duplicate.status).label.toLowerCase()}):
                  la trovi tra le tue richieste, non serve inviarla di nuovo.
                </p>
              ) : null}
              {alreadyRequested ? (
                <div className="trq__banner trq__banner--warn trq__already" role="status" data-testid="title-request-already">
                  <span>
                    «{alreadyRequested.title}» è già stato richiesto ({supportLabel(alreadyRequested.support_count).toLowerCase()}):
                    sostenerlo vale più di una seconda richiesta uguale.
                  </span>
                  <button type="button" className="trq__support trq__support--inline"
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

              {loggedIn ? (
                <button type="submit" className="trq__submit" disabled={!canSend} data-testid="title-request-submit">
                  {sending ? "Invio in corso…" : "Invia la richiesta"}
                </button>
              ) : (
                <div className="trq__guest" data-testid="title-request-guest">
                  <p className="trq__hint" style={{ marginTop: 20 }}>
                    Per inviare una richiesta serve un account: così possiamo mostrarti lo stato e avvisarti quando il titolo arriva.
                  </p>
                  <button type="button" className="trq__login" onClick={() => openAuthModal("login")} data-testid="title-request-login">
                    Accedi per richiedere
                  </button>
                </div>
              )}
            </form>
          </section>

          <section className="trq__card" aria-label="Le mie richieste">
            <h2>Le mie richieste</h2>
            <p className="trq__hint">Lo stato si aggiorna man mano che lavoriamo ai titoli richiesti.</p>
            {!loggedIn ? (
              <p className="trq__empty" data-testid="title-request-mine-guest">Accedi per vedere le tue richieste e il loro stato.</p>
            ) : mine === null ? (
              <p className="trq__empty">Caricamento…</p>
            ) : mineError && !mine.length ? (
              <div className="trq__banner trq__banner--err" role="alert">
                {mineError}{" "}
                <button type="button" className="trq__retry" onClick={loadMine}>Riprova</button>
              </div>
            ) : !mine.length ? (
              <p className="trq__empty" data-testid="title-request-mine-empty">
                Non hai ancora richiesto nessun titolo: fai la prima richiesta qui sopra,
                oppure sostieni un titolo già richiesto qui sotto.
              </p>
            ) : (
              <div className="trq__mine" data-testid="title-request-mine">
                {mine.map((item) => {
                  const support = Number(item.support_count || 0);
                  return (
                    <article key={item.id} className="trq__mine-item" data-testid={`title-request-mine-${item.id}`}>
                      <Poster path={item.poster_path} title={item.title} />
                      <div className="trq__mine-info">
                        <div className="trq__mine-top">
                          <span className="trq__mine-title">{item.title}</span>
                          <StatusBadge status={item.status} />
                        </div>
                        <span className="trq__meta">
                          {[item.year, mediaTypeLabel(item.media_type), fmtDate(item.created_at) && `richiesto il ${fmtDate(item.created_at)}`].filter(Boolean).join(" · ")}
                        </span>
                        <p className="trq__support">
                          <HeartIcon filled={support > 0} /> {supportLabel(support)}
                          {support > 0 ? " da altre persone" : " — condividi la pagina per farlo salire"}
                        </p>
                        {item.public_note ? (
                          <p className="trq__note"><strong>Nota:</strong> {item.public_note}</p>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="trq__card trq__community" id="gia-richiesti" aria-label="Titoli già richiesti">
          <div className="trq__community-head">
            <div>
              <h2>Già richiesti dalla community</h2>
              <p className="trq__hint trq__hint--flush">
                {loggedIn
                  ? "Sostieni i titoli che vuoi vedere anche tu: i più sostenuti salgono in cima."
                  : "Questi titoli sono già stati chiesti: accedi per sostenerli e farli salire in cima."}
              </p>
            </div>
            {community !== null && !communityError ? (
              <span className="trq__count" aria-live="polite" data-testid="title-request-community-count">
                {communityTotal === 1 ? "1 titolo" : `${communityTotal} titoli`}
              </span>
            ) : null}
          </div>

          <div className="trq__toolbar">
            <div className="trq__toolbar-search">
              <label className="trq__label" htmlFor="trq-community-q">Cerca tra i già richiesti</label>
              <input id="trq-community-q" className="trq__input" value={filters.q} autoComplete="off"
                onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                placeholder="Cerca un titolo…" data-testid="title-request-community-search" />
            </div>
            <div>
              <label className="trq__label" htmlFor="trq-community-status">Stato</label>
              <select id="trq-community-status" className="trq__select" value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                data-testid="title-request-community-status">
                <option value="open">Aperte (da sostenere)</option>
                {TITLE_REQUEST_STATUSES.map((status) => (
                  <option key={status.key} value={status.key}>{status.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="trq__label" htmlFor="trq-community-type">Tipo</label>
              <select id="trq-community-type" className="trq__select" value={filters.mediaType}
                onChange={(e) => setFilters((f) => ({ ...f, mediaType: e.target.value }))}
                data-testid="title-request-community-type">
                <option value="all">Film e serie TV</option>
                <option value="movie">Solo film</option>
                <option value="tv">Solo serie TV</option>
              </select>
            </div>
            <div>
              <label className="trq__label" htmlFor="trq-community-sort">Ordina per</label>
              <select id="trq-community-sort" className="trq__select" value={filters.sort}
                onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
                data-testid="title-request-community-sort">
                <option value="popular">Più sostenuti</option>
                <option value="recent">Più recenti</option>
                <option value="oldest">Più vecchi</option>
                <option value="title">Titolo A–Z</option>
              </select>
            </div>
          </div>

          {supportError ? (
            <p className="trq__banner trq__banner--err" role="alert" data-testid="title-request-support-error">{supportError}</p>
          ) : null}

          {community === null ? (
            <div className="trq__skeletons" aria-label="Caricamento titoli già richiesti" data-testid="title-request-community-loading">
              {[0, 1, 2].map((i) => <span key={i} className="trq__skeleton" aria-hidden="true" />)}
            </div>
          ) : communityError && !community.length ? (
            <div className="trq__empty trq__empty--box" role="alert" data-testid="title-request-community-error">
              <p>{communityError}</p>
              <button type="button" className="trq__retry" onClick={() => loadCommunity(1)}>Riprova</button>
            </div>
          ) : !community.length ? (
            <div className="trq__empty trq__empty--box" data-testid="title-request-community-empty">
              {filters.q || filters.status !== "open" || filters.mediaType !== "all" ? (
                <>
                  <p>Nessun titolo già richiesto con questi filtri.</p>
                  <button type="button" className="trq__retry" onClick={() => setFilters(DEFAULT_FILTERS)}>
                    Mostra tutte le richieste aperte
                  </button>
                </>
              ) : (
                <p>Ancora nessuna richiesta aperta: sii la prima persona a chiedere un titolo qui sopra.</p>
              )}
            </div>
          ) : (
            <>
              <div className={"trq__community-grid" + (communityLoading ? " is-loading" : "")}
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
                        <span className="trq__meta">
                          {[item.year, mediaTypeLabel(item.media_type),
                            fmtDate(item.created_at) && `richiesto il ${fmtDate(item.created_at)}`]
                            .filter(Boolean).join(" · ")}
                        </span>
                        <p className="trq__support">
                          <HeartIcon filled={support > 0} /> {supportLabel(support)}
                        </p>
                        {item.public_note ? (
                          <p className="trq__note"><strong>Nota:</strong> {item.public_note}</p>
                        ) : null}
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
