// @ts-nocheck
/**
 * Note di versione: compaiono una sola volta per ogni nuova versione (al primo
 * caricamento) e si riaprono dalla campanella delle notifiche.
 */
import { useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import {
  APP_VERSION,
  RELEASES,
  RELEASE_OPEN_EVENT,
  formatReleaseDate,
  hasSeenRelease,
  markReleaseSeen,
} from "src/config/release";
import "./release-notes.css";

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

export default function ReleaseNotesDialog() {
  const [open, setOpen] = useState(false);
  const [showOlder, setShowOlder] = useState(false);

  useEffect(() => {
    // Primo caricamento dopo un aggiornamento: si mostra una volta sola.
    const timer = window.setTimeout(() => {
      if (!hasSeenRelease()) setOpen(true);
    }, 900);
    const onOpen = () => { setShowOlder(false); setOpen(true); };
    window.addEventListener(RELEASE_OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(RELEASE_OPEN_EVENT, onOpen);
    };
  }, []);

  const close = () => {
    setOpen(false);
    markReleaseSeen();
  };

  const [current, ...older] = RELEASES;

  return (
    <Dialog
      open={open}
      onClose={close}
      aria-labelledby="rn-title"
      PaperProps={{ className: "rn-paper", "data-testid": "release-notes" }}
      BackdropProps={{ className: "rn-backdrop" }}
    >
      <div className="rn">
        <div className="rn__glow" aria-hidden="true" />
        <button type="button" className="rn__close" aria-label="Chiudi" onClick={close} data-testid="release-notes-close">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>

        <span className="rn__eyebrow">Novità · Aggiornamento</span>
        <h2 id="rn-title" className="rn__title">
          FlixIT <span className="rn__version">{APP_VERSION}</span>
        </h2>
        <p className="rn__subtitle">
          {current.title}
          <span className="rn__date"> · {formatReleaseDate(current.date)}</span>
        </p>

        <ul className="rn__list">
          {current.changes.map((change) => (
            <li key={change}><span className="rn__check"><CheckIcon /></span>{change}</li>
          ))}
        </ul>

        {older.length ? (
          <div className="rn__older">
            <button
              type="button"
              className="rn__toggle"
              aria-expanded={showOlder}
              onClick={() => setShowOlder((value) => !value)}
            >
              {showOlder ? "Nascondi versioni precedenti" : "Versioni precedenti"}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={showOlder ? "is-up" : ""}><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {showOlder ? older.map((release) => (
              <section key={release.version} className="rn__release">
                <h3>
                  {release.version}
                  <span> · {release.title} · {formatReleaseDate(release.date)}</span>
                </h3>
                <ul>
                  {release.changes.map((change) => <li key={change}>{change}</li>)}
                </ul>
              </section>
            )) : null}
          </div>
        ) : null}

        <button type="button" className="rn__cta" onClick={close}>Ho capito</button>
      </div>
    </Dialog>
  );
}
