// @ts-nocheck
/**
 * Sicurezza del proprio account: verifica in due passaggi (app di autenticazione) e chiusura
 * delle sessioni sugli altri dispositivi. Usato nella pagina Account e nel pannello admin.
 */
import { useCallback, useEffect, useState } from "react";
import { deviceHeaders } from "src/utils/device";
import "./security.css";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const token = () => { try { return localStorage.getItem("user_token") || ""; } catch { return ""; } };
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${token()}`, ...deviceHeaders() });

async function call(path, body, method = "POST") {
  const res = await fetch(`${API_URL}${path}`, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    throw new Error(typeof d === "string" ? d : d?.message || "Operazione non riuscita, riprova.");
  }
  return data;
}

function saveToken(next) {
  if (!next) return;
  try {
    localStorage.setItem("user_token", next);
    if (localStorage.getItem("admin_token")) localStorage.setItem("admin_token", next);
  } catch {}
  window.dispatchEvent(new Event("flixit-auth-changed"));
}

function RecoveryCodes({ codes, onDone }) {
  const text = `Dove Guardarlo — codici di recupero\nOgni codice vale una volta sola.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "doveguardarlo-codici-di-recupero.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="sp-box" data-testid="security-recovery-codes">
      <p className="sp-lead">Conserva questi codici in un posto sicuro. Ti servono per entrare se perdi il telefono: ognuno vale una volta sola e non te li mostreremo più.</p>
      <ol className="sp-codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
      <div className="sp-actions">
        <button type="button" className="sp-btn sp-btn--ghost" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copia</button>
        <button type="button" className="sp-btn sp-btn--ghost" onClick={download}>Scarica .txt</button>
        <button type="button" className="sp-btn" onClick={onDone} data-testid="security-codes-done">Li ho salvati</button>
      </div>
    </div>
  );
}

export default function SecurityPanel() {
  const [state, setState] = useState(null);
  const [step, setStep] = useState("idle"); // idle | password | scan | codes | disable | regen
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => call("/api/auth/security", null, "GET").then(setState).catch((e) => setMsg(["error", e.message])), []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg(["error", e.message]); } finally { setBusy(false); }
  };
  const reset = () => { setStep("idle"); setPassword(""); setCode(""); setSetup(null); };

  if (!state) return <p className="sp-muted" aria-live="polite">{msg ? msg[1] : "Caricamento…"}</p>;

  return (
    <div className="sp" data-testid="security-panel">
      {msg ? <p className={`sp-msg sp-msg--${msg[0]}`} role={msg[0] === "error" ? "alert" : "status"}>{msg[1]}</p> : null}

      <section className="sp-row">
        <div>
          <h3 className="sp-title">Verifica in due passaggi</h3>
          <p className="sp-muted">
            {state.mfa_enabled
              ? `Attiva. All'accesso ti chiediamo anche il codice dell'app. Codici di recupero rimasti: ${state.recovery_codes_left}.`
              : "Oltre alla password, all'accesso servirà un codice a 6 cifre generato da un'app come Google Authenticator, 1Password o Authy."}
          </p>
          {state.required && !state.mfa_enabled ? <p className="sp-warn">Per gli amministratori è obbligatoria: attivala per usare il pannello.</p> : null}
        </div>
        <span className={`sp-state ${state.mfa_enabled ? "is-on" : ""}`}>{state.mfa_enabled ? "Attiva" : "Non attiva"}</span>
      </section>

      {!state.mfa_enabled && step === "idle" ? (
        <button type="button" className="sp-btn" onClick={() => setStep("password")} data-testid="security-mfa-start">Attiva la verifica in due passaggi</button>
      ) : null}

      {step === "password" ? (
        <form className="sp-box" onSubmit={(e) => { e.preventDefault(); run(async () => { setSetup(await call("/api/auth/2fa/setup", { password })); setStep("scan"); }); }}>
          <label className="sp-label" htmlFor="sp-pass">Conferma la tua password</label>
          <input id="sp-pass" className="sp-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="security-mfa-password" />
          <div className="sp-actions">
            <button type="button" className="sp-btn sp-btn--ghost" onClick={reset}>Annulla</button>
            <button type="submit" className="sp-btn" disabled={busy || !password}>Continua</button>
          </div>
        </form>
      ) : null}

      {step === "scan" && setup ? (
        <form className="sp-box sp-scan" onSubmit={(e) => { e.preventDefault(); run(async () => {
          const out = await call("/api/auth/2fa/enable", { code });
          saveToken(out.token); setCodes(out.recovery_codes); setStep("codes"); load();
        }); }}>
          {/* SVG generato dal nostro backend (segno), non contenuto esterno. */}
          <div className="sp-qr" aria-label="Codice QR da inquadrare con l'app di autenticazione" role="img" dangerouslySetInnerHTML={{ __html: setup.qr_svg }} />
          <div>
            <p className="sp-lead">1. Inquadra il codice con l'app di autenticazione. Non puoi inquadrarlo? Inserisci questa chiave a mano:</p>
            <code className="sp-secret" data-testid="security-mfa-secret">{setup.secret.match(/.{1,4}/g).join(" ")}</code>
            <label className="sp-label" htmlFor="sp-code">2. Scrivi il codice a 6 cifre che vedi nell'app</label>
            <input id="sp-code" className="sp-input sp-input--code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required data-testid="security-mfa-code" />
            <div className="sp-actions">
              <button type="button" className="sp-btn sp-btn--ghost" onClick={reset}>Annulla</button>
              <button type="submit" className="sp-btn" disabled={busy || code.length !== 6} data-testid="security-mfa-confirm">Attiva</button>
            </div>
          </div>
        </form>
      ) : null}

      {step === "codes" ? <RecoveryCodes codes={codes} onDone={() => { reset(); setMsg(["success", "Verifica in due passaggi attiva. Le altre sessioni sono state chiuse."]); }} /> : null}

      {state.mfa_enabled && step === "idle" ? (
        <div className="sp-actions">
          <button type="button" className="sp-btn sp-btn--ghost" onClick={() => setStep("regen")}>Nuovi codici di recupero</button>
          {!state.required ? <button type="button" className="sp-btn sp-btn--ghost sp-btn--danger" onClick={() => setStep("disable")}>Disattiva</button> : null}
        </div>
      ) : null}

      {step === "regen" ? (
        <form className="sp-box" onSubmit={(e) => { e.preventDefault(); run(async () => { const out = await call("/api/auth/2fa/recovery-codes", { code }); setCodes(out.recovery_codes); setStep("codes"); load(); }); }}>
          <label className="sp-label" htmlFor="sp-regen">Codice dell'app (i codici vecchi smetteranno di funzionare)</label>
          <input id="sp-regen" className="sp-input sp-input--code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} required />
          <div className="sp-actions">
            <button type="button" className="sp-btn sp-btn--ghost" onClick={reset}>Annulla</button>
            <button type="submit" className="sp-btn" disabled={busy || !code}>Genera</button>
          </div>
        </form>
      ) : null}

      {step === "disable" ? (
        <form className="sp-box" onSubmit={(e) => { e.preventDefault(); run(async () => { await call("/api/auth/2fa/disable", { password, code }); reset(); setMsg(["success", "Verifica in due passaggi disattivata."]); load(); }); }}>
          <label className="sp-label" htmlFor="sp-dpass">Password</label>
          <input id="sp-dpass" className="sp-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <label className="sp-label" htmlFor="sp-dcode">Codice dell'app o codice di recupero</label>
          <input id="sp-dcode" className="sp-input sp-input--code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} required />
          <div className="sp-actions">
            <button type="button" className="sp-btn sp-btn--ghost" onClick={reset}>Annulla</button>
            <button type="submit" className="sp-btn sp-btn--danger" disabled={busy || !password || !code}>Disattiva</button>
          </div>
        </form>
      ) : null}

      <section className="sp-row sp-row--sep">
        <div>
          <h3 className="sp-title">Sessioni</h3>
          <p className="sp-muted">Hai usato il tuo account su un computer non tuo, o pensi che qualcuno abbia la tua password? Chiudi l'accesso ovunque tranne qui.</p>
        </div>
        <button type="button" className="sp-btn sp-btn--ghost" disabled={busy} data-testid="security-logout-all"
          onClick={() => run(async () => { const out = await call("/api/auth/logout-all"); saveToken(out.token); setMsg(["success", "Fatto: sei rimasto collegato solo su questo dispositivo."]); })}>
          Esci dagli altri dispositivi
        </button>
      </section>
    </div>
  );
}
