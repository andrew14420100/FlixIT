// @ts-nocheck
/**
 * Note di versione: compaiono una sola volta dopo ogni aggiornamento e si
 * riaprono dalla campanella delle notifiche, sulla versione scelta.
 */
import { useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { DgGlassIcon } from "src/components/Logo";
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
  const index = RELEASES.findIndex((item) => item.version === release.version);
  const newer = index > 0 ? RELEASES[index - 1] : null;
  const older = index >= 0 && index < RELEASES.length - 1 ? RELEASES[index + 1] : null;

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
      transitionDuration={{ enter: 380, exit: 240 }}
    >
      <div className="rn">
        <div className="rn__glow" aria-hidden="true" />
        <button type="button" className="rn__close" aria-label="Chiudi" onClick={close} data-testid="release-notes-close">
          <CloseRoundedIcon sx={{ fontSize: 22 }} />
        </button>

        <header className="rn__head">
          <DgGlassIcon size={56} />
          <div className="rn__meta">
            <span className="rn__eyebrow">{isCurrent ? "Novità di oggi" : "Aggiornamento precedente"}</span>
            <span className="rn__version-line">
              <span className="rn__version">Versione {release.version}</span>
              <span className="rn__date">{formatReleaseDate(release.releasedAt)}</span>
            </span>
          </div>
        </header>

        <h2 id="rn-title" className="rn__title">{release.title}</h2>

        <p className="rn__label">Cosa cambia per te</p>
        <ol className="rn__list" key={release.version}>
          {release.changes.map((change, n) => (
            <li key={change} style={{ animationDelay: (0.06 * n + 0.1) + "s" }}>
              <span className="rn__num" aria-hidden="true">{n + 1}</span>
              <span className="rn__text">{renderBold(change)}</span>
            </li>
          ))}
        </ol>

        <div className="rn__nav">
          <button type="button" className="rn__navbtn" disabled={!older} onClick={() => older && setVersion(older.version)} data-testid="release-notes-older">
            <ChevronLeftRoundedIcon sx={{ fontSize: 20 }} />{older ? "Versione " + older.version : "Prima versione"}
          </button>
          <button type="button" className="rn__navbtn" disabled={!newer} onClick={() => newer && setVersion(newer.version)} data-testid="release-notes-newer">
            {newer ? "Versione " + newer.version : "Ultima versione"}<ChevronRightRoundedIcon sx={{ fontSize: 20 }} />
          </button>
        </div>

        <button type="button" className="rn__cta" onClick={close} data-testid="release-notes-ok">Ho capito</button>
      </div>
    </Dialog>
  );
}

/** «**testo**» nelle note di versione diventa grassetto. */
function renderBold(text) {
  return String(text || "").split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part
  );
}
