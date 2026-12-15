// @ts-nocheck
/**
 * Filtri del catalogo.
 * Computer: barra di ricerca e una griglia ordinata di menu a tendina, con i filtri attivi sotto.
 * Telefono: ricerca, pulsante «Filtri» che apre un pannello dal basso con tutte le opzioni a gruppi.
 */
import { useEffect, useMemo, useState } from "react";
import useMediaQuery from "@mui/material/useMediaQuery";
import Drawer from "@mui/material/Drawer";
import SearchIcon from "@mui/icons-material/Search";
import CloseIcon from "@mui/icons-material/Close";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import FilterDropdown, { ratingOption } from "./FilterDropdown";
import "./archive-filters.css";
import { genreNameById, translateGenreName } from "src/utils/genres";

export const FILTER_KEYS = ["q", "type", "genre", "provider", "offer", "quality", "year", "rating", "runtime", "lang", "country", "age", "status", "views"];

const GROUPS = [
  { id: "type", label: "Tipo", source: "types" },
  { id: "genre", label: "Genere", source: "genres" },
  { id: "provider", label: "Piattaforma", source: "providers" },
  { id: "offer", label: "Come guardarlo", source: "offers" },
  { id: "quality", label: "Qualità", source: "qualities" },
  { id: "year", label: "Anno", source: "years" },
  { id: "rating", label: "Voto", source: "ratings", renderOption: ratingOption },
  { id: "runtime", label: "Durata", source: "runtimes" },
  { id: "lang", label: "Lingua originale", source: "languages" },
  { id: "country", label: "Paese", source: "countries" },
  { id: "age", label: "Età", source: "ages" },
  { id: "status", label: "Stato della serie", source: "statuses" },
  { id: "views", label: "Visualizzazioni", source: "views" },
];

function optionsFor(group, options) {
  if (group.id === "genre") return (options?.genres || []).map((g) => ({ key: g.id, label: genreNameById(g.id) || genreNameById(g.id, "tv") || translateGenreName(g.name) }));
  if (group.id === "provider" && options?.mine) return [{ key: "mine", label: "Le mie piattaforme" }, ...(options?.providers || [])];
  return options?.[group.source] || [];
}

function labelFor(group, options, value) {
  const found = optionsFor(group, options).find((o) => String(o.key) === String(value));
  return found ? found.label : String(value);
}

export default function ArchiveFilters({ options, filters, onChange, onReset, sortControl }) {
  const phone = useMediaQuery("(max-width:899px)");
  const [text, setText] = useState(filters.q || "");
  const [sheet, setSheet] = useState(false);
  const active = useMemo(() => GROUPS.filter((g) => filters[g.id]), [filters]);

  useEffect(() => { setText(filters.q || ""); }, [filters.q]);
  useEffect(() => {
    const t = setTimeout(() => { if ((text || "") !== (filters.q || "")) onChange("q", text || null); }, 350);
    return () => clearTimeout(t);
  }, [text]);

  const search = (
    <label className="af-search">
      <SearchIcon className="af-search__icon" aria-hidden="true" />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Cerca un film o una serie" aria-label="Cerca un film o una serie" enterKeyHint="search" autoComplete="off" data-testid="archive-search-input" />
      {text ? (
        <button type="button" onClick={() => setText("")} aria-label="Cancella ricerca" data-testid="archive-search-clear"><CloseIcon sx={{ fontSize: 18 }} /></button>
      ) : null}
    </label>
  );

  const chips = active.length ? (
    <div className="af-active" data-testid="archive-active-filters">
      {active.map((g) => (
        <button key={g.id} type="button" className="af-chip" onClick={() => onChange(g.id, null)}>
          <span className="af-chip__k">{g.label}:</span> {labelFor(g, options, filters[g.id])}
          <CloseIcon sx={{ fontSize: 15 }} />
        </button>
      ))}
      <button type="button" className="af-clear" onClick={onReset} data-testid="archive-reset-filters">Azzera tutto</button>
    </div>
  ) : null;

  if (phone) {
    return (
      <div className="af af--phone" data-testid="archive-filters">
        {search}
        <div className="af-bar">
          <button type="button" className={"af-open" + (active.length ? " is-on" : "")} onClick={() => setSheet(true)} data-testid="archive-open-filters">
            <TuneRoundedIcon sx={{ fontSize: 19 }} /> Filtri{active.length ? ` · ${active.length}` : ""}
          </button>
          {sortControl}
        </div>
        {chips}

        <Drawer anchor="bottom" open={sheet} onClose={() => setSheet(false)} PaperProps={{ className: "af-sheet" }}>
          <div className="af-sheet__head">
            <strong>Filtri</strong>
            <button type="button" onClick={() => setSheet(false)} aria-label="Chiudi"><CloseIcon /></button>
          </div>
          <div className="af-sheet__body">
            {GROUPS.map((g) => {
              const list = optionsFor(g, options);
              if (!list.length) return null;
              return (
                <section key={g.id} className="af-group">
                  <h3>{g.label}</h3>
                  <div className={"af-options" + (list.length > 14 ? " is-long" : "")}>
                    {list.map((o) => {
                      const on = String(filters[g.id] ?? "") === String(o.key);
                      return (
                        <button key={o.key} type="button" className={"af-opt" + (on ? " is-on" : "")}
                          onClick={() => onChange(g.id, on ? null : o.key)} data-testid={`archive-option-${g.id}-${o.key}`}>
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
          <div className="af-sheet__foot">
            <button type="button" className="af-reset" onClick={onReset} disabled={!active.length}>Azzera</button>
            <button type="button" className="af-show" onClick={() => setSheet(false)}>Mostra i risultati</button>
          </div>
        </Drawer>
      </div>
    );
  }

  return (
    <div className="af af--desk" data-testid="archive-filters">
      {search}
      <div className="af-grid">
        {GROUPS.map((g) => (
          <FilterDropdown key={g.id} id={g.id} label={g.label} value={filters[g.id] ?? null} onChange={(v) => onChange(g.id, v)}
            renderOption={g.renderOption} options={optionsFor(g, options)} />
        ))}
      </div>
      {chips}
    </div>
  );
}
