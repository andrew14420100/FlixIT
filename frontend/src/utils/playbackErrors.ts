/**
 * Classificazione degli esiti del player: un errore temporaneo non deve sembrare
 * «contenuto mancante», e l'utente deve sapere se riprovare ha senso.
 */
export type PlaybackProblem =
  | "not_available" // nessun video autorizzato per questo titolo
  | "server_unreachable" // il servizio risponde con errore o non risponde
  | "timeout" // attesa scaduta
  | "auth" // serve l'accesso o la sessione è scaduta
  | "unsupported_format" // il browser non sa riprodurre la sorgente
  | "playback" // errore durante la riproduzione
  | "network_lost" // connessione del dispositivo assente
  | "cancelled"; // operazione annullata (cambio pagina o episodio)

export interface PlaybackFailure {
  kind: PlaybackProblem;
  message?: string;
}

const COPY: Record<PlaybackProblem, { title: string; message: string; retry: boolean }> = {
  not_available: {
    title: "Video non disponibile",
    message: "Per questo titolo non c'è ancora un video che possiamo mostrare.",
    retry: false,
  },
  server_unreachable: {
    title: "Servizio momentaneamente non raggiungibile",
    message: "Il server video non ha risposto correttamente. Di solito si risolve in pochi secondi.",
    retry: true,
  },
  timeout: {
    title: "Il video sta impiegando troppo",
    message: "La preparazione ha superato il tempo di attesa. Puoi riprovare subito.",
    retry: true,
  },
  auth: {
    title: "Accesso richiesto",
    message: "Accedi al tuo account per guardare questo video. Se eri già dentro, la sessione è scaduta.",
    retry: false,
  },
  unsupported_format: {
    title: "Formato non supportato da questo browser",
    message: "Il video esiste, ma questo browser non riesce a riprodurlo. Prova con Chrome, Edge o Safari aggiornati.",
    retry: false,
  },
  playback: {
    title: "La riproduzione si è interrotta",
    message: "Si è verificato un errore durante la riproduzione.",
    retry: true,
  },
  network_lost: {
    title: "Connessione assente",
    message: "Il dispositivo risulta offline. Il video riprenderà quando la connessione torna.",
    retry: true,
  },
  cancelled: { title: "", message: "", retry: false },
};

export function describeProblem(failure: PlaybackFailure) {
  const copy = COPY[failure.kind] || COPY.server_unreachable;
  return { title: copy.title, message: failure.message || copy.message, retry: copy.retry };
}

/** Esito di una risposta HTTP del servizio video. null = risposta valida da leggere. */
export function problemFromStatus(status: number): PlaybackProblem | null {
  if (status === 401 || status === 403) return "auth";
  if (status === 404 || status === 410) return "not_available";
  if (status === 415) return "unsupported_format";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500 || status === 429) return "server_unreachable";
  if (status >= 400) return "not_available";
  return null;
}

/** Esito di un'eccezione di fetch. `timedOut` distingue il nostro timeout dall'annullamento per cambio pagina. */
export function problemFromError(error: unknown, timedOut: boolean): PlaybackProblem {
  const name = (error as { name?: string })?.name;
  if (name === "AbortError") return timedOut ? "timeout" : "cancelled";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "network_lost";
  return "server_unreachable";
}

/** Errore di un elemento <video> (MediaError.code). */
export function problemFromMediaError(code?: number): PlaybackProblem {
  if (code === 4) return "unsupported_format"; // MEDIA_ERR_SRC_NOT_SUPPORTED
  if (code === 2) return typeof navigator !== "undefined" && navigator.onLine === false ? "network_lost" : "server_unreachable";
  return "playback";
}

/** Il problema A è «più grave» di B ai fini del messaggio? (un guasto temporaneo prevale su «non disponibile») */
export function worse(a: PlaybackProblem, b: PlaybackProblem): PlaybackProblem {
  const rank: PlaybackProblem[] = ["cancelled", "not_available", "unsupported_format", "playback", "timeout", "server_unreachable", "network_lost", "auth"];
  return rank.indexOf(a) >= rank.indexOf(b) ? a : b;
}
