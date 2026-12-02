// @ts-nocheck
/**
 * Popup di lancio di doveguardarlo: annuncia che il sito è online e spiega
 * funzioni, pagine e account. Compare da solo a ogni visitatore finché non lo
 * chiude; si riapre da «Guida al sito».
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import EuroRoundedIcon from "@mui/icons-material/EuroRounded";
import HighQualityRoundedIcon from "@mui/icons-material/HighQualityRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
import MovieRoundedIcon from "@mui/icons-material/MovieRounded";
import LiveTvRoundedIcon from "@mui/icons-material/LiveTvRounded";
import CategoryRoundedIcon from "@mui/icons-material/CategoryRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import InfoRoundedIcon from "@mui/icons-material/InfoRounded";
import BookmarkRoundedIcon from "@mui/icons-material/BookmarkRounded";
import PlayCircleRoundedIcon from "@mui/icons-material/PlayCircleRounded";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import SupportAgentRoundedIcon from "@mui/icons-material/SupportAgentRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import FaceRoundedIcon from "@mui/icons-material/FaceRounded";
import InstallMobileRoundedIcon from "@mui/icons-material/InstallMobileRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import { Wordmark } from "src/components/Logo";
import { useAuthModal } from "src/store/authModal";
import { markReleaseSeen } from "src/config/release";
import "./welcome.css";

// v2: il nuovo popup ricompare anche a chi aveva chiuso la versione precedente.
const SEEN_KEY = "dg:welcome-seen-v2";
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

const TABS = [
  { id: "where", label: "Come funziona" },
  { id: "pages", label: "Le pagine" },
  { id: "account", label: "Account" },
  { id: "tips", label: "Consigli" },
];

function Where() {
  return (
    <div className="wl-bento">
      <div className="wl-tile wl-tile--hero">
        <span className="wl-tile__kicker">La funzione principale</span>
        <span className="wl-tile__title">Un pulsante, tutte le piattaforme.</span>
        <span className="wl-tile__text">
          Su ogni film e serie premi <b>Dove guardarlo</b>: vedi subito dove è disponibile in Italia, in abbonamento,
          a noleggio o da acquistare.
        </span>
        <span className="wl-fake" aria-hidden="true">
          <span className="wl-fake__btn"><PlaceRoundedIcon />Dove guardarlo</span>
          <span className="wl-fake__row"><i className="is-sub">Abbonamento</i><em /><small>incluso · 4K</small></span>
          <span className="wl-fake__row"><i className="is-rent">Noleggio</i><em /><small>prezzo · HD</small></span>
        </span>
      </div>
      <div className="wl-tile"><span className="wl-tile__icon"><EuroRoundedIcon /></span><span className="wl-tile__name">Prezzi esatti</span><span className="wl-tile__text">Noleggio e acquisto, dove la piattaforma li pubblica.</span></div>
      <div className="wl-tile"><span className="wl-tile__icon"><HighQualityRoundedIcon /></span><span className="wl-tile__name">Qualità</span><span className="wl-tile__text">SD, HD o 4K, sotto ogni piattaforma.</span></div>
      <div className="wl-tile"><span className="wl-tile__icon"><OpenInNewRoundedIcon /></span><span className="wl-tile__name">Link diretto</span><span className="wl-tile__text">Un tocco e sei sulla pagina del titolo.</span></div>
      <div className="wl-tile"><span className="wl-tile__icon"><PlayArrowRoundedIcon /></span><span className="wl-tile__name">Guarda qui</span><span className="wl-tile__text">I film di pubblico dominio partono nel nostro player.</span></div>
    </div>
  );
}

const PAGES = [
  { Icon: HomeRoundedIcon, name: "Home", text: "In evidenza, tendenze, novità e generi." },
  { Icon: MovieRoundedIcon, name: "Film", text: "Uscite, più visti e consigliati." },
  { Icon: LiveTvRoundedIcon, name: "Serie TV", text: "Con stagioni ed episodi." },
  { Icon: CategoryRoundedIcon, name: "Catalogo", text: "Filtri per genere, anno, paese, servizio e qualità." },
  { Icon: SearchRoundedIcon, name: "Ricerca", text: "La lente in alto trova qualsiasi titolo." },
  { Icon: InfoRoundedIcon, name: "Scheda del titolo", text: "Trama, cast, trailer, simili e Dove guardarlo." },
];

const ACCOUNT = [
  { Icon: BookmarkRoundedIcon, name: "La mia lista", text: "Salva i titoli da vedere." },
  { Icon: PlayCircleRoundedIcon, name: "Continua a guardare", text: "Riprendi da dove eri." },
  { Icon: FaceRoundedIcon, name: "Profilo e avatar", text: "Avatar, nome e password." },
  { Icon: NotificationsRoundedIcon, name: "Notifiche", text: "La campanella ti avvisa delle novità." },
  { Icon: SupportAgentRoundedIcon, name: "Assistenza", text: "Apri un ticket allo staff." },
  { Icon: WorkspacePremiumRoundedIcon, name: "Premium", text: "Sezioni esclusive della redazione." },
];

function Grid({ items, note }) {
  return (
    <>
      <div className="wl-grid">
        {items.map(({ Icon, name, text }) => (
          <div className="wl-tile" key={name}>
            <span className="wl-tile__icon"><Icon /></span>
            <span className="wl-tile__name">{name}</span>
            <span className="wl-tile__text">{text}</span>
          </div>
        ))}
      </div>
      {note ? <p className="wl-note">{note}</p> : null}
    </>
  );
}

function Tips({ loggedIn }) {
  const tips = [
    { Icon: SearchRoundedIcon, text: <>Cerca il titolo che hai in mente e premi <b>Dove guardarlo</b>.</> },
    { Icon: BookmarkRoundedIcon, text: loggedIn ? <>Salva in <b>La mia lista</b> quello che vuoi vedere più tardi.</> : <>Crea un <b>account gratuito</b> per salvare i titoli e riprendere i video.</> },
    { Icon: InstallMobileRoundedIcon, text: <>Sul telefono usa <b>Aggiungi a schermata Home</b>: il sito si apre come un'app.</> },
    { Icon: MenuBookRoundedIcon, text: <>Questa guida si riapre da <b>Guida al sito</b>, nel menu del profilo.</> },
  ];
  return (
    <div className="wl-tips">
      {tips.map(({ Icon, text }, index) => (
        <div className="wl-tip" key={index}>
          <span className="wl-tip__n">{index + 1}</span>
          <Icon className="wl-tip__icon" />
          <span>{text}</span>
        </div>
      ))}
    </div>
  );
}

export default function WelcomeDialog() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const [ind, setInd] = useState({ left: 0, width: 0 });
  const tabRefs = useRef([]);
  const openAuthModal = useAuthModal((s) => s.openModal);
  const loggedIn = typeof window !== "undefined" && !!localStorage.getItem("user_token");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!hasSeenWelcome()) {
        setTab(0);
        setOpen(true);
      }
    }, 600);
    const onOpen = () => {
      setTab(0);
      setOpen(true);
    };
    window.addEventListener(WELCOME_OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(WELCOME_OPEN_EVENT, onOpen);
    };
  }, []);

  // Pillola che scivola sotto la scheda attiva.
  useEffect(() => {
    if (!open) return undefined;
    const measure = () => {
      const el = tabRefs.current[tab];
      if (el) setInd({ left: el.offsetLeft, width: el.offsetWidth });
    };
    const frame = window.requestAnimationFrame(measure);
    const late = window.setTimeout(measure, 400);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(late);
      window.removeEventListener("resize", measure);
    };
  }, [open, tab]);

  const close = useCallback(() => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
    markReleaseSeen();
  }, []);

  const onTabKey = (event) => {
    if (event.key === "ArrowRight") setTab((t) => (t + 1) % TABS.length);
    if (event.key === "ArrowLeft") setTab((t) => (t - 1 + TABS.length) % TABS.length);
  };

  const current = TABS[tab].id;

  return (
    <Dialog
      open={open}
      onClose={close}
      aria-labelledby="wl-title"
      PaperProps={{ className: "wl-paper", "data-testid": "welcome-dialog" }}
      BackdropProps={{ className: "wl-backdrop" }}
      transitionDuration={{ enter: 380, exit: 260 }}
    >
      <div className="wl">
        <div className="wl__bg" aria-hidden="true">
          <span className="wl__orb wl__orb--a" />
          <span className="wl__orb wl__orb--b" />
          <span className="wl__grid" />
        </div>

        <button type="button" className="wl__close" onClick={close} aria-label="Chiudi" data-testid="welcome-close">
          <CloseRoundedIcon />
        </button>

        <header className="wl__head">
          <span className="wl-live" data-testid="welcome-live"><span className="wl-live__dot" />Il sito è finalmente online</span>
          <h2 id="wl-title" className="wl__logo">
            <span className="wl__halo" aria-hidden="true" />
            <Wordmark height={58} testId="welcome-logo" />
          </h2>
          <p className="wl__claim">
            Scopri <b>dove guardare</b> ogni film e serie TV in Italia: piattaforma, prezzo e qualità, in un solo posto.
          </p>
        </header>

        <div className="wl__tabs" role="tablist" aria-label="Guida al sito" onKeyDown={onTabKey}>
          <span className="wl__ind" style={{ transform: `translateX(${ind.left}px)`, width: ind.width }} aria-hidden="true" />
          {TABS.map(({ id, label }, index) => (
            <button
              key={id}
              ref={(el) => (tabRefs.current[index] = el)}
              type="button"
              role="tab"
              aria-selected={index === tab}
              tabIndex={index === tab ? 0 : -1}
              className={"wl__tab" + (index === tab ? " is-active" : "")}
              onClick={() => setTab(index)}
              data-testid={"welcome-tab-" + id}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="wl__body" role="tabpanel" key={current} data-testid={"welcome-pane-" + current}>
          {current === "where" && <Where />}
          {current === "pages" && <Grid items={PAGES} note="Il menu in alto (sul telefono la barra in basso) ti porta ovunque." />}
          {current === "account" && <Grid items={ACCOUNT} note="Puoi esplorare tutto anche senza account. Tutto si gestisce da «Il mio account», nel menu dell'avatar." />}
          {current === "tips" && <Tips loggedIn={loggedIn} />}
        </div>

        <footer className="wl__foot">
          {loggedIn ? (
            <button type="button" className="wl-cta" onClick={close} data-testid="welcome-finish">
              Entra nel sito<ArrowForwardRoundedIcon />
            </button>
          ) : (
            <>
              <button type="button" className="wl-cta wl-cta--ghost" onClick={close} data-testid="welcome-finish">Esplora subito</button>
              <button type="button" className="wl-cta" onClick={() => { close(); openAuthModal("register"); }} data-testid="welcome-register">
                Crea un account gratis<ArrowForwardRoundedIcon />
              </button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
