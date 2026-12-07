// @ts-nocheck
/**
 * Popup speciale della versione che annuncia il canale Telegram, disegnato come una chat di Telegram.
 * Si usa solo per le note di versione con `special: "telegram"`: le altre restano normali.
 */
import Dialog from "@mui/material/Dialog";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { TELEGRAM_CHANNEL, TELEGRAM_CHAT, TELEGRAM_RULES, TelegramPlane } from "./telegramLinks";
import "./telegram.css";

function Time() {
  return (
    <span className="tgd__time">
      ora
      <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true"><path d="M1 5.2l2.8 2.8L10 1.6M6.2 8l.2.2L13.4 1.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}

export default function TelegramLaunchDialog({ open, onClose, release }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby="tgd-title"
      PaperProps={{ className: "tgd-paper", "data-testid": "release-notes" }}
      BackdropProps={{ className: "tgd-backdrop" }}
      transitionDuration={{ enter: 380, exit: 240 }}
    >
      <div className="tgd">
        <header className="tgd__bar">
          <img className="tgd__avatar" src="/icon-192.png" alt="" />
          <div className="tgd__who">
            <strong id="tgd-title">doveguardarlo</strong>
            <span>canale ufficiale · Telegram</span>
          </div>
          <button type="button" className="tgd__x" aria-label="Chiudi" onClick={onClose} data-testid="release-notes-close">
            <CloseRoundedIcon sx={{ fontSize: 22 }} />
          </button>
        </header>

        <div className="tgd__chat">
          <div className="tgd__date"><span>Oggi</span></div>

          <div className="tgd__bubble" style={{ animationDelay: ".05s" }}>
            <p className="tgd__big">🎉 <b>Siamo finalmente su Telegram!</b></p>
            <p>
              Da oggi doveguardarlo ha il suo <b>canale ufficiale</b>: ogni film e serie appena arrivati in Italia
              ti arrivano direttamente sul telefono, insieme alle piattaforme dove guardarli.
            </p>
            <Time />
          </div>

          <div className="tgd__bubble" style={{ animationDelay: ".18s" }}>
            <p><b>📬 Cosa trovi nel canale</b></p>
            <ul className="tgd__list">
              <li>🖼 La <b>locandina</b> con le piattaforme scritte in grande</li>
              <li>💶 Se è <b>in abbonamento</b>, <b>a noleggio</b> o <b>da acquistare</b></li>
              <li>⭐ Voto, genere, durata e la <b>trama</b></li>
              <li>▶️ Il <b>trailer</b> e il pulsante <b>«Dove guardarlo»</b> per la scheda completa</li>
              <li>✅ Solo titoli <b>già usciti</b>: niente film solo al cinema</li>
            </ul>
            <p className="tgd__muted">I post arrivano in automatico, appena un titolo è disponibile.</p>
            <Time />
          </div>

          <div className="tgd__bubble" style={{ animationDelay: ".31s" }}>
            <p><b>💬 La chat della community</b></p>
            <p>Accanto al canale c'è una chat per consigli, opinioni e uscite. Per tenerla piacevole ci sono poche regole:</p>
            <ol className="tgd__rules">
              {TELEGRAM_RULES.map(([title, detail], i) => (
                <li key={title}>
                  <span className="tgd__num">{i + 1}</span>
                  <span><b>{title}</b><em>{detail}</em></span>
                </li>
              ))}
            </ol>
            <p className="tgd__warn">
              🛡 Un bot controlla la chat: chi infrange una regola riceve un'ammonizione <span aria-hidden="true">🟥⬜⬜</span>,
              alla <b>terza</b> scatta il ban.
            </p>
            <Time />
          </div>

          <div className="tgd__keys" style={{ animationDelay: ".42s" }}>
            <a href={TELEGRAM_CHANNEL} target="_blank" rel="noopener noreferrer" data-testid="telegram-popup-channel">📢 Canale</a>
            <a href={TELEGRAM_CHAT} target="_blank" rel="noopener noreferrer" data-testid="telegram-popup-chat">💬 Chat</a>
          </div>
        </div>

        <div className="tgd__foot" role="group">
          <a className="tgd__join" href={TELEGRAM_CHANNEL} target="_blank" rel="noopener noreferrer" onClick={onClose} data-testid="release-notes-ok">
            <TelegramPlane size={20} /> Unisciti al canale
          </a>
          <button type="button" className="tgd__later" onClick={onClose}>Più tardi</button>
          {release?.version ? <span className="tgd__ver">Versione {release.version}</span> : null}
        </div>
      </div>
    </Dialog>
  );
}
