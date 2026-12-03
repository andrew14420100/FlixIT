// @ts-nocheck
/** Banner in home: siamo arrivati su Telegram. Si può chiudere (resta chiuso su quel dispositivo). */
import { useState } from "react";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { TELEGRAM_CHANNEL, TELEGRAM_CHAT, TelegramPlane } from "./telegramLinks";
import "./telegram.css";

const KEY = "dg:telegram-banner-closed";

export default function TelegramBanner() {
  const [closed, setClosed] = useState(() => {
    try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
  });
  if (closed) return null;
  const close = () => {
    setClosed(true);
    try { localStorage.setItem(KEY, "1"); } catch {}
  };
  return (
    <section className="tgb" data-testid="telegram-banner" aria-label="doveguardarlo su Telegram">
      <div className="tgb__card">
        <div className="tgb__glow" aria-hidden="true" />
        <span className="tgb__logo"><TelegramPlane size={34} /></span>
        <div className="tgb__text">
          <span className="tgb__eyebrow">Novità</span>
          <h2 className="tgb__title">Siamo finalmente su Telegram!</h2>
          <p className="tgb__sub">
            Ogni film e serie appena arrivati in Italia, con le piattaforme dove guardarli, direttamente sul telefono.
            E una chat per consigli e opinioni.
          </p>
        </div>
        <div className="tgb__actions">
          <a className="tgb__btn tgb__btn--main" href={TELEGRAM_CHANNEL} target="_blank" rel="noopener noreferrer" data-testid="telegram-banner-channel">
            <TelegramPlane size={20} /> Unisciti al canale
          </a>
          <a className="tgb__btn tgb__btn--ghost" href={TELEGRAM_CHAT} target="_blank" rel="noopener noreferrer" data-testid="telegram-banner-chat">
            Entra nella chat
          </a>
        </div>
        <button type="button" className="tgb__close" aria-label="Chiudi" onClick={close} data-testid="telegram-banner-close">
          <CloseRoundedIcon sx={{ fontSize: 20 }} />
        </button>
      </div>
    </section>
  );
}
