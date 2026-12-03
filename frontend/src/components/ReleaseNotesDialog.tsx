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
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import BuildRoundedIcon from "@mui/icons-material/BuildRounded";
import {
  CHANGE_KINDS,
  latestVisibleVersion,
  visibleChanges,
  visibleReleases,
  RELEASE_OPEN_EVENT,
  findRelease,
  formatReleaseDate,
  hasSeenRelease,
  markReleaseSeen,
} from "src/config/release";
import "./release-notes.css";
import TelegramLaunchDialog from "src/components/telegram/TelegramLaunchDialog";
import { hasSeenWelcome } from "src/components/WelcomeDialog";

export default function ReleaseNotesDialog() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(() => latestVisibleVersion());

  useEffect(() => {
    // Primo caricamento dopo un aggiornamento: si mostra una volta sola.
    const timer = window.setTimeout(() => {
      // Chi vede la guida di benvenuto non riceve anche le note di versione.
      if (!hasSeenRelease() && hasSeenWelcome()) {
        setVersion(latestVisibleVersion());
        setOpen(true);
      }
    }, 900);
    const onOpen = (event) => {
      setVersion(event?.detail?.version || latestVisibleVersion());
      setOpen(true);
    };
    window.addEventListener(RELEASE_OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(RELEASE_OPEN_EVENT, onOpen);
    };
  }, []);

  const list = visibleReleases();
  const found = findRelease(version);
  const release = list.find((item) => item.version === found.version) || list[0] || found;
  const isCurrent = release.version === (list[0] || release).version;
  const index = list.findIndex((item) => item.version === release.version);
  const newer = index > 0 ? list[index - 1] : null;
  const older = index >= 0 && index < list.length - 1 ? list[index + 1] : null;
  const changes = visibleChanges(release);
  const groups = CHANGE_KINDS
    .map((kind) => ({ ...kind, items: changes.filter((change) => change.kind === kind.key) }))
    .filter((group) => group.items.length);

  const close = () => {
    setOpen(false);
    markReleaseSeen(release.version);
  };

  // Solo la versione che annuncia Telegram ha il popup in stile Telegram.
  if (release.special === "telegram") {
    return <TelegramLaunchDialog open={open} onClose={close} release={release} />;
  }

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

        <div className="rn__groups" key={release.version}>
          {groups.map((group, g) => (
            <section key={group.key} className={"rn__group rn__group--" + group.key} style={{ animationDelay: (0.08 * g + 0.08) + "s" }}>
              <h3 className="rn__group-title">
                <span className="rn__group-icon" aria-hidden="true">{KIND_ICONS[group.key]}</span>
                {group.label}
                <span className="rn__group-count">{group.items.length}</span>
              </h3>
              <ul className="rn__list">
                {group.items.map((change) => (
                  <li key={change.text}>
                    <span className="rn__dot" aria-hidden="true" />
                    <span className="rn__text">{renderBold(change.text)}</span>
                    {change.admin ? <span className="rn__admin">Solo admin</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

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

const KIND_ICONS = {
  major: <AutoAwesomeRoundedIcon sx={{ fontSize: 16 }} />,
  improve: <TuneRoundedIcon sx={{ fontSize: 16 }} />,
  fix: <BuildRoundedIcon sx={{ fontSize: 15 }} />,
};

/** «**testo**» nelle note di versione diventa grassetto. */
function renderBold(text) {
  return String(text || "").split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part
  );
}
