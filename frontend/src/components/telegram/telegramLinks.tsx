// @ts-nocheck
export const TELEGRAM_CHANNEL = "https://t.me/doveguardarlo";
export const TELEGRAM_CHAT = "https://t.me/doveguardarlo_chat";

export const TELEGRAM_RULES = [
  ["Rispetto per tutti", "niente insulti, offese o discriminazioni"],
  ["Niente pirateria", "vietati link a siti pirata, torrent o streaming illegali"],
  ["Niente spam né pubblicità", "nessun invito ad altri gruppi o canali"],
  ["Niente spoiler senza avviso", "scrivi «SPOILER» prima del finale"],
  ["Niente flood", "non mandare tanti messaggi di fila"],
  ["Niente contenuti volgari", "vietati contenuti violenti o per adulti"],
];

/** Logo dell'aereo di carta di Telegram. */
export function TelegramPlane({ size = 22, color = "#fff" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: "block", flex: "none" }}>
      <path fill={color} d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  );
}
