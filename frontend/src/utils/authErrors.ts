// @ts-nocheck
/** Messaggio da mostrare per una risposta di accesso non riuscita (stesso testo ovunque). */
export function authErrorMessage(status, data, fallback = "Email o password non corrette.") {
  const d = data?.detail;
  const code = typeof d === "object" ? d?.code : null;
  if (code === "banned") return `Account sospeso${d.reason ? `: ${d.reason}` : ""}. Contatta l'assistenza.`;
  if (code === "account_locked") return d.message || "Per sicurezza questo account è bloccato: chiedi un link di accesso all'amministratore.";
  if (code === "too_many_attempts" || status === 429) return "Troppi tentativi. Per sicurezza riprova tra 15 minuti.";
  if (code === "otp_invalid") return "Codice non valido. Controlla l'app e riprova.";
  if (typeof d === "string") return d;
  if (d?.message) return d.message;
  return fallback;
}

/** Vero se il server chiede il codice della verifica in due passaggi. */
export function needsOtp(status, data) {
  return status === 401 && data?.detail?.code === "otp_required";
}
