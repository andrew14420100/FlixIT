// @ts-nocheck
/**
 * «Richiedi un titolo»: cerca su TMDB (endpoint pubblico esistente) oppure
 * inserisci a mano titolo/anno/tipo. Serve l'account; le mie richieste
 * mostrano stato e note pubbliche dell'admin.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthModal } from "src/store/authModal";
import {
  apiErrorMessage,
  buildTitleRequestPayload,
  findDuplicateRequest,
  isDuplicateError,
  mediaTypeLabel,
  parseYear,
  posterUrl,
  statusMeta,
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

  useEffect(() => { loadMine(); }, [loadMine]);
  // Dopo l'accesso dalla finestra modale la pagina si aggiorna da sola.
  useEffect(() => {
    const check = () => {
      const now = Boolean(token());
      setLoggedIn((prev) => {
        if (now && !prev) loadMine();
        return now;
      });
    };
    const id = window.setInterval(check, 1500);
    window.addEventListener("focus", check);
    return () => { window.clearInterval(id); window.removeEventListener("focus", check); };
  }, [loadMine]);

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
          Cercalo e richiedilo: lo aggiungiamo appena possibile e qui segui lo stato della tua richiesta,
          dalla presa in carico all'aggiunta in catalogo.
        </p>

        <div className="trq__grid">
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
              <p className="trq__banner trq__banner--err" role="alert">{mineError}</p>
            ) : !mine.length ? (
              <p className="trq__empty" data-testid="title-request-mine-empty">
                Non hai ancora richiesto nessun titolo: la prima richiesta la fai qui a fianco.
              </p>
            ) : (
              <div className="trq__mine" data-testid="title-request-mine">
                {mine.map((item) => {
                  const meta = statusMeta(item.status);
                  const support = Number(item.support_count || 0);
                  return (
                    <article key={item.id} className="trq__mine-item" data-testid={`title-request-mine-${item.id}`}>
                      <Poster path={item.poster_path} title={item.title} />
                      <div className="trq__mine-info">
                        <div className="trq__mine-top">
                          <span className="trq__mine-title">{item.title}</span>
                          <span className="trq__badge" style={{ color: meta.color, borderColor: meta.color + "88", background: meta.color + "1f" }}>
                            {meta.label}
                          </span>
                        </div>
                        <span className="trq__meta">
                          {[item.year, mediaTypeLabel(item.media_type), fmtDate(item.created_at)].filter(Boolean).join(" · ")}
                        </span>
                        {support > 1 ? <p className="trq__support">Richiesto da {support} persone</p> : null}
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
      </div>
    </main>
  );
}

export default Component;
