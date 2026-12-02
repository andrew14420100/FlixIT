// @ts-nocheck
/**
 * Popup di benvenuto di doveguardarlo: spiega a cosa serve il sito, le sue
 * funzioni, le pagine e l'account. Compare una volta sola (anche a chi usava
 * già il sito con il vecchio nome) e si riapre da «Guida al sito».
 */
import { useCallback, useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import RocketLaunchRoundedIcon from "@mui/icons-material/RocketLaunchRounded";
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
import EuroRoundedIcon from "@mui/icons-material/EuroRounded";
import HighQualityRoundedIcon from "@mui/icons-material/HighQualityRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import InstallMobileRoundedIcon from "@mui/icons-material/InstallMobileRounded";
import { DgAppIcon, Wordmark } from "src/components/Logo";
import { useAuthModal } from "src/store/authModal";
import { markReleaseSeen } from "src/config/release";
import "./welcome.css";

const SEEN_KEY = "dg:welcome-seen";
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

const STEPS = [
  { id: "intro", label: "Benvenuto", Icon: AutoAwesomeRoundedIcon },
  { id: "where", label: "Dove guardarlo", Icon: PlaceRoundedIcon },
  { id: "pages", label: "Le pagine", Icon: GridViewRoundedIcon },
  { id: "account", label: "Il tuo account", Icon: PersonRoundedIcon },
  { id: "start", label: "Si parte", Icon: RocketLaunchRoundedIcon },
];

function Intro() {
  return (
    <>
      <div className="wl-hero">
        <DgAppIcon size={84} />
        <div className="wl-hero__mark"><span className="wl-eyebrow">Benvenuto su</span><span className="wl-hero__domain">doveguardarlo.eu</span></div>
      </div>
      <h2 className="wl-title">Tutto il cinema, in un posto solo.</h2>
      <p className="wl-lead">
        doveguardarlo è la guida a film e serie TV: scopri cosa vedere e, soprattutto, <b>dove guardarlo</b> in Italia,
        su quale piattaforma, a quale prezzo e in che qualità. Senza saltare da un'app all'altra.
      </p>
      <div className="wl-chips">
        <span className="wl-chip"><MovieRoundedIcon />Film e serie TV</span>
        <span className="wl-chip"><PlaceRoundedIcon />Piattaforme italiane</span>
        <span className="wl-chip"><EuroRoundedIcon />Prezzi e qualità</span>
        <span className="wl-chip"><PlayArrowRoundedIcon />Film liberi da guardare qui</span>
      </div>
    </>
  );
}

function Where() {
  return (
    <>
      <span className="wl-eyebrow">La funzione principale</span>
      <h2 className="wl-title">Premi «Dove guardarlo» e scopri subito dove vederlo.</h2>
      <p className="wl-lead">
        Su ogni film e serie trovi il pulsante <b>Dove guardarlo</b>. Si apre una scheda con tutte le piattaforme
        disponibili in Italia, divise per tipo di offerta.
      </p>
      <div className="wl-demo" aria-hidden="true">
        <div className="wl-demo__btn"><PlaceRoundedIcon />Dove guardarlo</div>
        <div className="wl-demo__rows">
          <div className="wl-demo__row"><span className="wl-demo__tag is-sub">Abbonamento</span><span className="wl-demo__line" /><span className="wl-demo__meta">incluso · 4K</span></div>
          <div className="wl-demo__row"><span className="wl-demo__tag is-rent">Noleggio</span><span className="wl-demo__line" /><span className="wl-demo__meta">prezzo · HD</span></div>
          <div className="wl-demo__row"><span className="wl-demo__tag is-buy">Acquisto</span><span className="wl-demo__line" /><span className="wl-demo__meta">prezzo · 4K</span></div>
        </div>
      </div>
      <ul className="wl-points">
        <li><EuroRoundedIcon /><span><b>Prezzo esatto</b> di noleggio e acquisto, dove la piattaforma lo pubblica.</span></li>
        <li><HighQualityRoundedIcon /><span><b>Qualità</b> disponibile (SD, HD, 4K) sotto ogni piattaforma.</span></li>
        <li><OpenInNewRoundedIcon /><span>Un tocco e vai <b>direttamente alla pagina del titolo</b> sulla piattaforma.</span></li>
        <li><PlayArrowRoundedIcon /><span>Per i film di <b>pubblico dominio</b> o con licenza libera compare <b>Guarda</b>: parte qui, nel nostro player.</span></li>
      </ul>
    </>
  );
}

const PAGES = [
  { Icon: HomeRoundedIcon, name: "Home", text: "Il titolo in evidenza, le tendenze, le novità e le righe per genere." },
  { Icon: MovieRoundedIcon, name: "Film", text: "Solo film: uscite, più visti, al cinema e consigliati." },
  { Icon: LiveTvRoundedIcon, name: "Serie TV", text: "Solo serie, con stagioni ed episodi di ogni titolo." },
  { Icon: CategoryRoundedIcon, name: "Catalogo", text: "Tutto l'archivio, con filtri per genere, anno, paese, servizio e qualità." },
  { Icon: SearchRoundedIcon, name: "Ricerca", text: "La lente in alto: trovi qualsiasi film o serie in un attimo." },
  { Icon: InfoRoundedIcon, name: "Pagina del titolo", text: "Trama, cast, trailer, stagioni, titoli simili e Dove guardarlo." },
];

function Pages() {
  return (
    <>
      <span className="wl-eyebrow">Come muoversi</span>
      <h2 className="wl-title">Le pagine del sito</h2>
      <p className="wl-lead">Il menu in alto (sul telefono la barra in basso) ti porta ovunque.</p>
      <div className="wl-grid">
        {PAGES.map(({ Icon, name, text }) => (
          <div className="wl-card" key={name}>
            <span className="wl-card__icon"><Icon /></span>
            <span className="wl-card__name">{name}</span>
            <span className="wl-card__text">{text}</span>
          </div>
        ))}
      </div>
    </>
  );
}

const ACCOUNT = [
  { Icon: BookmarkRoundedIcon, name: "La mia lista", text: "Salva i titoli da vedere e ritrovali sempre." },
  { Icon: PlayCircleRoundedIcon, name: "Continua a guardare", text: "Riprendi i video da dove li avevi lasciati." },
  { Icon: FaceRoundedIcon, name: "Profilo e avatar", text: "Scegli l'avatar, cambia nome e password." },
  { Icon: NotificationsRoundedIcon, name: "Notifiche", text: "La campanella ti avvisa delle novità del sito." },
  { Icon: SupportAgentRoundedIcon, name: "Assistenza", text: "Apri un ticket e segui le risposte dello staff." },
  { Icon: WorkspacePremiumRoundedIcon, name: "Premium", text: "Sezioni esclusive scelte dalla redazione e vantaggi del piano." },
];

function Account() {
  return (
    <>
      <span className="wl-eyebrow">Gratis, in pochi secondi</span>
      <h2 className="wl-title">Il tuo account</h2>
      <p className="wl-lead">Puoi esplorare tutto anche senza account. Con un account gratuito hai in più:</p>
      <div className="wl-list">
        {ACCOUNT.map(({ Icon, name, text }) => (
          <div className="wl-item" key={name}>
            <span className="wl-item__icon"><Icon /></span>
            <span className="wl-item__body"><b>{name}</b><span>{text}</span></span>
          </div>
        ))}
      </div>
      <p className="wl-note">Tutto si gestisce da <b>Il mio account</b>, nel menu dell'avatar in alto a destra.</p>
    </>
  );
}

function Start({ loggedIn }) {
  return (
    <>
      <div className="wl-hero wl-hero--small"><DgAppIcon size={64} /></div>
      <h2 className="wl-title">Sei pronto. Buona visione!</h2>
      <p className="wl-lead">Tre consigli per partire:</p>
      <ul className="wl-points">
        <li><SearchRoundedIcon /><span>Cerca il titolo che hai in mente e premi <b>Dove guardarlo</b>.</span></li>
        <li><BookmarkRoundedIcon /><span>{loggedIn ? "Salva in La mia lista quello che vuoi vedere più tardi." : "Crea un account gratuito per salvare i titoli e riprendere i video."}</span></li>
        <li><InstallMobileRoundedIcon /><span>Sul telefono usa <b>Aggiungi a schermata Home</b>: doveguardarlo si apre come un'app.</span></li>
      </ul>
      <p className="wl-note">Questa guida si riapre quando vuoi da <b>Guida al sito</b>, nel menu del profilo.</p>
    </>
  );
}

export default function WelcomeDialog() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const openAuthModal = useAuthModal((s) => s.openModal);
  const loggedIn = typeof window !== "undefined" && !!localStorage.getItem("user_token");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!hasSeenWelcome()) {
        setStep(0);
        setOpen(true);
      }
    }, 700);
    const onOpen = () => {
      setStep(0);
      setOpen(true);
    };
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
    // Chi ha appena letto la guida non riceve anche le note di versione.
    markReleaseSeen();
  }, []);

  const go = useCallback((next) => {
    setStep((current) => {
      const target = Math.max(0, Math.min(STEPS.length - 1, next));
      setDir(target >= current ? 1 : -1);
      return target;
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "ArrowRight") go(step + 1);
      if (event.key === "ArrowLeft") go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, go]);

  const last = step === STEPS.length - 1;
  const current = STEPS[step];

  return (
    <Dialog
      open={open}
      onClose={close}
      aria-labelledby="wl-heading"
      PaperProps={{ className: "wl-paper", "data-testid": "welcome-dialog" }}
      BackdropProps={{ className: "wl-backdrop" }}
      transitionDuration={{ enter: 320, exit: 260 }}
    >
      <div className="wl">
        <div className="wl__aurora" aria-hidden="true" />

        <aside className="wl__side">
          <div className="wl__brand"><Wordmark height={26} testId="welcome-side-logo" /></div>
          <nav className="wl__steps" aria-label="Sezioni della guida">
            {STEPS.map(({ id, label, Icon }, index) => (
              <button
                type="button"
                key={id}
                className={"wl__step" + (index === step ? " is-active" : "") + (index < step ? " is-done" : "")}
                onClick={() => go(index)}
                aria-current={index === step ? "step" : undefined}
                data-testid={"welcome-step-" + id}
              >
                <span className="wl__step-icon"><Icon /></span>
                <span className="wl__step-label">{label}</span>
              </button>
            ))}
          </nav>
          <span className="wl__side-foot">doveguardarlo.eu</span>
        </aside>

        <section className="wl__main">
          <button type="button" className="wl__close" onClick={close} aria-label="Chiudi la guida" data-testid="welcome-close">
            <CloseRoundedIcon />
          </button>
          <span id="wl-heading" className="wl__sr">Guida di benvenuto: {current.label}</span>

          <div className={"wl__pane " + (dir > 0 ? "is-fwd" : "is-back")} key={current.id} data-testid={"welcome-pane-" + current.id}>
            {current.id === "intro" && <Intro />}
            {current.id === "where" && <Where />}
            {current.id === "pages" && <Pages />}
            {current.id === "account" && <Account />}
            {current.id === "start" && <Start loggedIn={loggedIn} />}
          </div>

          <footer className="wl__foot">
            <div className="wl__dots" aria-hidden="true">
              {STEPS.map((s, index) => (
                <span key={s.id} className={"wl__dot" + (index === step ? " is-active" : "")} />
              ))}
            </div>
            <div className="wl__actions">
              {step > 0 ? (
                <button type="button" className="wl-btn wl-btn--ghost" onClick={() => go(step - 1)} data-testid="welcome-back">
                  <ArrowBackRoundedIcon />Indietro
                </button>
              ) : (
                <button type="button" className="wl-btn wl-btn--ghost" onClick={close} data-testid="welcome-skip">Salta</button>
              )}
              {!last ? (
                <button type="button" className="wl-btn wl-btn--primary" onClick={() => go(step + 1)} data-testid="welcome-next">
                  Avanti<ArrowForwardRoundedIcon />
                </button>
              ) : loggedIn ? (
                <button type="button" className="wl-btn wl-btn--primary" onClick={close} data-testid="welcome-finish">
                  Inizia a esplorare<ArrowForwardRoundedIcon />
                </button>
              ) : (
                <>
                  <button type="button" className="wl-btn wl-btn--ghost" onClick={close} data-testid="welcome-finish">Esplora senza account</button>
                  <button type="button" className="wl-btn wl-btn--primary" onClick={() => { close(); openAuthModal("register"); }} data-testid="welcome-register">
                    Crea un account gratis<ArrowForwardRoundedIcon />
                  </button>
                </>
              )}
            </div>
          </footer>
        </section>
      </div>
    </Dialog>
  );
}
