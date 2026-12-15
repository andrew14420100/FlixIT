// @ts-nocheck
/**
 * «Le mie piattaforme»: finestra di scelta, barra in home e piccolo logo sulle copertine.
 * openMyPlatforms() apre la finestra da qualunque punto del sito.
 */
import { useEffect, useMemo, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { useUserFeatures, providersOf, requestProviders, onProviders, keyOf } from "src/store/userFeatures";
import "./my-platforms.css";

const OPEN_EVENT = "dg:open-platforms";
const LOGO = (path, size = "w92") => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);

export function openMyPlatforms() {
  try { window.dispatchEvent(new CustomEvent(OPEN_EVENT)); } catch {}
}

export function MyPlatformsHost() {
  const { catalog, platforms, savePlatforms, load, telegram, linkTelegram } = useUserFeatures();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(platforms);
  const logged = (() => { try { return !!localStorage.getItem("user_token"); } catch { return false; } })();

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onOpen = () => {
      setDraft(useUserFeatures.getState().platforms);
      setOpen(true);
      // Se il catalogo non e' mai arrivato, riprova all'apertura.
      if (!useUserFeatures.getState().catalog.length) load(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [load]);

  const toggle = (name) => setDraft((list) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]));
  const save = async () => { await savePlatforms(draft); setOpen(false); };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      PaperProps={{ className: "mp-paper" }}
      aria-labelledby="mp-title"
      data-testid="my-platforms-dialog"
      sx={{ zIndex: 30000 }}
      slotProps={{ backdrop: { sx: { backgroundColor: "rgba(4,4,8,.72)" } } }}
    >
      <div className="mp">
        <button type="button" className="mp__x" aria-label="Chiudi" onClick={() => setOpen(false)}><CloseRoundedIcon /></button>
        <h2 id="mp-title" className="mp__title">Le mie piattaforme</h2>
        <p className="mp__sub">Scegli gli abbonamenti che hai: li evidenziamo in tutto il sito e puoi vedere solo i titoli che sono lì.</p>
        {!catalog?.length ? (
          <p className="mp__sub" role="status">
            Caricamento piattaforme…{" "}
            <button type="button" className="mp__ghost" onClick={() => load(true)}>Riprova</button>
          </p>
        ) : null}
        <div className="mp__grid">
          {(catalog || []).map((p) => {
            const on = draft.includes(p.name);
            return (
              <button key={p.id} type="button" className={"mp__opt" + (on ? " is-on" : "")} onClick={() => toggle(p.name)} aria-pressed={on}>
                {p.logo ? <span className="mp__logo"><img src={LOGO(p.logo)} alt="" /></span> : <span className="mp__ph">{p.name[0]}</span>}
                <span className="mp__name">{p.name}</span>
                <span className="mp__check" aria-hidden="true">{on ? "✓" : ""}</span>
              </button>
            );
          })}
        </div>
        {logged ? (
          <div className="mp__tg">
            <div>
              <strong>Avvisi su Telegram</strong>
              <span>{telegram ? "Collegato: ricevi lì le uscite e i cali di prezzo." : "Ricevi su Telegram le uscite che aspetti e i cali di prezzo."}</span>
            </div>
            {!telegram ? <button type="button" className="mp__ghost" onClick={linkTelegram}>Collega</button> : <span className="mp__ok">Attivo</span>}
          </div>
        ) : null}
        <div className="mp__foot">
          <button type="button" className="mp__ghost" onClick={() => setDraft([])} disabled={!draft.length}>Nessuna</button>
          <button type="button" className="mp__save" onClick={save}>Salva{draft.length ? ` (${draft.length})` : ""}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Barra in home: le piattaforme scelte e l'interruttore «Solo le mie». */
export function MyPlatformsBar() {
  const { platforms, catalog, onlyMine, setOnlyMine, load } = useUserFeatures();
  useEffect(() => { load(); }, [load]);
  const chosen = useMemo(() => (catalog || []).filter((p) => platforms.includes(p.name)), [catalog, platforms]);

  if (!platforms.length) {
    return (
      <div className="mpb">
        <button type="button" className="mpb__pill" onClick={openMyPlatforms}>
          <span className="mpb__plus" aria-hidden="true">+</span> Scegli le tue piattaforme
        </button>
      </div>
    );
  }
  return (
    <div className="mpb">
      <button type="button" className="mpb__pill" onClick={openMyPlatforms} title="Modifica le mie piattaforme">
        <span className="mpb__logos">
          {chosen.slice(0, 5).map((p) => (p.logo ? <img key={p.id} src={LOGO(p.logo)} alt={p.name} /> : null))}
        </span>
        Le mie piattaforme
      </button>
      <button type="button" className={"mpb__switch" + (onlyMine ? " is-on" : "")} onClick={() => setOnlyMine(!onlyMine)} aria-pressed={onlyMine}>
        <span className="mpb__knob" aria-hidden="true" /> Solo le mie
      </button>
    </div>
  );
}

/** Ritorna i nomi delle mie piattaforme su cui si trova il titolo (aggiornato quando arrivano i dati). */
export function useOnMyPlatforms(type, id) {
  const platforms = useUserFeatures((s) => s.platforms);
  const key = id ? keyOf(type, id) : "";
  const [, tick] = useState(0);
  useEffect(() => {
    if (!key || !platforms.length) return undefined;
    requestProviders([key]);
    return onProviders(() => tick((n) => n + 1));
  }, [key, platforms.length]);
  if (!key || !platforms.length) return [];
  return (providersOf(key) || []).filter((name) => platforms.includes(name));
}

/** Piccolo logo sulla copertina quando il titolo è su una delle mie piattaforme. */
export function MyPlatformMark({ type, id }) {
  const mine = useOnMyPlatforms(type, id);
  const catalog = useUserFeatures((s) => s.catalog);
  if (!mine.length) return null;
  const logo = (catalog || []).find((p) => p.name === mine[0])?.logo;
  return (
    <span className="mpm" title={"Incluso nel tuo " + mine[0]}>
      {logo ? <img src={LOGO(logo)} alt="" /> : null}
      <span>Nel tuo {mine[0]}</span>
    </span>
  );
}
