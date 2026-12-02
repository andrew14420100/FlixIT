// @ts-nocheck
/**
 * Note di versione: compaiono una sola volta dopo ogni aggiornamento e si
 * riaprono dalla campanella delle notifiche, sulla versione scelta.
 */
import { useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import {
  APP_VERSION,
  RELEASE_OPEN_EVENT,
  findRelease,
  formatReleaseDate,
  hasSeenRelease,
  markReleaseSeen,
} from "src/config/release";
import "./release-notes.css";
import { hasSeenWelcome } from "src/components/WelcomeDialog";

export default function ReleaseNotesDialog() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(APP_VERSION);

  useEffect(() => {
    // Primo caricamento dopo un aggiornamento: si mostra una volta sola.
    const timer = window.setTimeout(() => {
      // Chi vede la guida di benvenuto non riceve anche le note di versione.
      if (!hasSeenRelease() && hasSeenWelcome()) {
        setVersion(APP_VERSION);
        setOpen(true);
      }
    }, 900);
    const onOpen = (event) => {
      setVersion(event?.detail?.version || APP_VERSION);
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
          doveguardarlo <span className="rn__version">{release.version}</span>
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

        <button type="button" className="rn__cta" onClick={close}>Ho capito</button>
      </div>
    </Dialog>
  );
}
