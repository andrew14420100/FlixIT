// @ts-nocheck
/**
 * Footer globale: lo stesso su home, catalogo/archivio, scheda dettaglio,
 * piattaforme e ricerca. Lo monta MainLayout (non la Premium /premium, che
 * ha già il suo footer in PricingPage, né il player).
 * Solo link esistenti nel codice (Termini e Privacy hanno la loro pagina);
 * i contatti sono l'Assistenza dell'account e Telegram.
 */
import { Link, useLocation } from "react-router-dom";
import { Wordmark } from "../Logo";
import { TELEGRAM_CHANNEL, TELEGRAM_CHAT, TelegramPlane } from "src/components/telegram/telegramLinks";
import "./footer.css";

const EXPLORE_LINKS = [
  { label: "Home", to: "/" },
  { label: "Film", to: "/film" },
  { label: "Serie TV", to: "/serie-tv" },
  { label: "Catalogo", to: "/archivio" },
  { label: "Piattaforme", to: "/piattaforme" },
  { label: "Premium", to: "/premium" },
  { label: "Richiedi un titolo", to: "/richiedi-un-titolo" },
];

const HELP_LINKS = [
  { label: "Termini", to: "/termini" },
  { label: "Privacy e cookie", to: "/privacy" },
  { label: "Contatti / Assistenza", to: "/account?section=support" },
  { label: "La mia lista", to: "/my-list" },
];

function FooterColumn({ title, links, pathname }) {
  return (
    <nav className="dg-footer__col" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {links.map((link) => (
          <li key={link.to}>
            <Link
              to={link.to}
              aria-current={pathname === link.to ? "page" : undefined}
              data-testid={"footer-link-" + link.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function Footer() {
  const { pathname } = useLocation();
  return (
    <footer className="dg-footer" data-testid="global-footer">
      <div className="dg-footer__inner">
        <div className="dg-footer__brand">
          <Link to="/" className="dg-footer__logo" aria-label="doveguardarlo – Home" data-testid="footer-logo">
            <Wordmark height={36} testId="footer-logo-svg" />
          </Link>
          <p className="dg-footer__tagline">
            Film e serie TV in streaming in Italia: scopri subito su quale piattaforma guardarli, anche in 4K.
          </p>
          <div className="dg-footer__telegram">
            <a
              className="dg-footer__tg dg-footer__tg--main"
              href={TELEGRAM_CHANNEL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-telegram-channel"
            >
              <TelegramPlane size={18} /> Canale Telegram
            </a>
            <a
              className="dg-footer__tg"
              href={TELEGRAM_CHAT}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-telegram-chat"
            >
              <TelegramPlane size={18} /> Chat Telegram
            </a>
          </div>
        </div>

        <FooterColumn title="Esplora" links={EXPLORE_LINKS} pathname={pathname} />
        <FooterColumn title="Aiuto" links={HELP_LINKS} pathname={pathname} />
      </div>

      <div className="dg-footer__bar">
        <div className="dg-footer__bar-inner">
          <p className="dg-footer__copy" data-testid="footer-text">
            doveguardarlo &copy; {new Date().getFullYear()} — Tutti i diritti riservati.
          </p>
          <p className="dg-footer__note">Dove guardare film e serie in Italia.</p>
        </div>
      </div>
    </footer>
  );
}
