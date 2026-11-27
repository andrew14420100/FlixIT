// @ts-nocheck
/**
 * Note di versione: compaiono una sola volta dopo ogni aggiornamento e si
 * riaprono dalla campanella delle notifiche (anche per le versioni precedenti).
 */
import { useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import {
  APP_VERSION,
  RELEASES,
  RELEASE_OPEN_EVENT,
  findRelease,
  formatReleaseDate,
  hasSeenRelease,
  markReleaseSeen,
} from "src/config/release";
import "./release-notes.css";

export default function ReleaseNotesDialog() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(APP_VERSION);
  const [showOlder, setShowOlder] = useState(false);

  useEffect(() => {
    // Primo caricamento dopo un aggiornamento: si mostra una volta sola.
    const timer = window.setTimeout(() => {
      if (!hasSeenRelease()) {
        setVersion(APP_VERSION);
        setOpen(true);
      }
    }, 900);
    const onOpen = (event) => {
      setVersion(event?.detail?.version || APP_VERSION);
      setShowOlder(false);
      setOpen(true);
    };
    window.addEventListener(RELEASE_OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(RELEASE_OPEN_EVENT, onOpen);
    };
  }, []);

  const release = findRelease(version);
  const isCurrent = release.version === APP_VERSION;
  const others = RELEASES.filter((item) => item.version !== release.version);

  const close = () => {
    setOpen(false);
    markReleaseSeen(release.version);
  };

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
          <CloseRoundedIcon sx={{ fontSize: 22 }} />
        </button>

        <span className="rn__eyebrow">{isCurrent ? "Novità · Ultimo aggiornamento" : "Novità · Versione precedente"}</span>
        <h2 id="rn-title" className="rn__title">
          FlixIT <span className="rn__version">{release.version}</span>
        </h2>
        <p className="rn__subtitle">
          {release.title}
          <span className="rn__date"> · {formatReleaseDate(release.releasedAt)}</span>
        </p>

        <ul className="rn__list">
          {release.changes.map((change) => (
            <li key={change}><span className="rn__check"><CheckRoundedIcon sx={{ fontSize: 16 }} /></span>{change}</li>
          ))}
        </ul>

        {others.length ? (
          <div className="rn__older">
            <button
              type="button"
              className="rn__toggle"
              aria-expanded={showOlder}
              onClick={() => setShowOlder((value) => !value)}
            >
              {showOlder ? "Nascondi le altre versioni" : "Altre versioni"}
              <ExpandMoreRoundedIcon className={showOlder ? "is-up" : ""} sx={{ fontSize: 20 }} />
            </button>
            {showOlder ? others.map((item) => (
              <section key={item.version} className="rn__release">
                <h3>
                  {item.version}
                  <span> · {item.title} · {formatReleaseDate(item.releasedAt)}</span>
                </h3>
                <ul>
                  {item.changes.map((change) => <li key={change}>{change}</li>)}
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
