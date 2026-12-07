// @ts-nocheck
/**
 * Popup di lancio di doveguardarlo: il messaggio principale è che il sito è
 * pubblico; sotto, in breve, funzioni, pagine e account. Compare da solo a
 * ogni visitatore finché non lo chiude; si riapre da «Guida al sito».
 */
import { useCallback, useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import PublicRoundedIcon from "@mui/icons-material/PublicRounded";
import { DgGlassIcon, WordmarkText } from "src/components/Logo";
import { useAuthModal } from "src/store/authModal";
import { markReleaseSeen } from "src/config/release";
import "./welcome.css";

// v3: il popup del lancio pubblico ricompare anche a chi aveva chiuso i precedenti.
const SEEN_KEY = "dg:welcome-seen-v3";
export const WELCOME_OPEN_EVENT = "dg:open-welcome";

export function hasSeenWelcome() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function openWelcome() {
  try {
    window.dispatchEvent(new CustomEvent(WELCOME_OPEN_EVENT));
  } catch {}
}

const COLUMNS = [
  {
    Icon: PlaceRoundedIcon,
    title: "Dove guardarlo",
    lead: "Su ogni film e serie premi «Dove guardarlo»:",
    items: [
      "tutte le piattaforme italiane dove è disponibile",
      "abbonamento, noleggio o acquisto",
      "prezzo esatto e qualità (SD, HD, 4K)",
      "un tocco e vai alla pagina del titolo",
    ],
  },
  {
    Icon: GridViewRoundedIcon,
    title: "Le pagine",
    lead: "Dal menu in alto (sul telefono, in basso):",
    items: [
      "Home: in evidenza, tendenze e novità",
      "Film e Serie TV, con stagioni ed episodi",
      "Catalogo con filtri per genere, anno e servizio",
      "Ricerca e scheda del titolo con trama, cast e trailer",
    ],
  },
  {
    Icon: PersonRoundedIcon,
    title: "Il tuo account",
    lead: "Gratuito, in pochi secondi. Ti dà:",
    items: [
      "La mia lista, per salvare i titoli da vedere",
      "profilo con avatar, nome e password",
      "notifiche delle novità e assistenza con ticket",
      "Premium, con le sezioni scelte dalla redazione",
    ],
  },
];

export default function WelcomeDialog() {
  const [open, setOpen] = useState(false);
  const openAuthModal = useAuthModal((s) => s.openModal);
  const loggedIn = typeof window !== "undefined" && !!localStorage.getItem("user_token");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!hasSeenWelcome()) setOpen(true);
    }, 600);
    const onOpen = () => setOpen(true);
    window.addEventListener(WELCOME_OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(WELCOME_OPEN_EVENT, onOpen);
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
    markReleaseSeen();
  }, []);

  return (
    <Dialog
      open={open}
      onClose={close}
      aria-labelledby="wl-title"
      aria-describedby="wl-desc"
      PaperProps={{ className: "wl-paper", "data-testid": "welcome-dialog" }}
      BackdropProps={{ className: "wl-backdrop" }}
      transitionDuration={{ enter: 420, exit: 260 }}
    >
      <div className="wl">
        <div className="wl__glow" aria-hidden="true" />

        <button type="button" className="wl__close" onClick={close} aria-label="Chiudi" data-testid="welcome-close">
          <CloseRoundedIcon />
        </button>

        <header className="wl__hero">
          <div className="wl__brand">
            <span className="wl__icon"><DgGlassIcon size={104} /></span>
            <WordmarkText size={38} />
          </div>

          <span className="wl__badge" data-testid="welcome-public">
            <span className="wl__dot" />
            <PublicRoundedIcon />
            Online · aperto a tutti
          </span>

          <h2 id="wl-title" className="wl__title">
            Da oggi il sito è <span className="wl__accent">pubblico</span>.
          </h2>
          <p id="wl-desc" className="wl__lead">
            doveguardarlo.eu è finalmente online e aperto a tutti, gratis. Cerca un film o una serie e scopri
            subito dove guardarlo in Italia: piattaforma, prezzo e qualità, in un solo posto.
          </p>
        </header>

        <div className="wl__cols">
          {COLUMNS.map(({ Icon, title, lead, items }) => (
            <section className="wl-col" key={title}>
              <div className="wl-col__head">
                <span className="wl-col__icon"><Icon /></span>
                <h3 className="wl-col__title">{title}</h3>
              </div>
              <p className="wl-col__lead">{lead}</p>
              <ul className="wl-col__list">
                {items.map((item) => (
                  <li key={item}><CheckRoundedIcon />{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="wl__foot" role="group">
          {loggedIn ? (
            <button type="button" className="wl-cta" onClick={close} data-testid="welcome-finish">
              Entra nel sito<ArrowForwardRoundedIcon />
            </button>
          ) : (
            <>
              <button type="button" className="wl-cta wl-cta--glass" onClick={close} data-testid="welcome-finish">Esplora subito</button>
              <button type="button" className="wl-cta" onClick={() => { close(); openAuthModal("register"); }} data-testid="welcome-register">
                Crea un account gratis<ArrowForwardRoundedIcon />
              </button>
            </>
          )}
          <span className="wl__hint">Questa guida si riapre da «Guida al sito», nel menu del profilo.</span>
        </div>
      </div>
    </Dialog>
  );
}
