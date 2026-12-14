// @ts-nocheck
/**
 * Invito o link di accesso (/invito/:token): chi lo riceve sceglie la password.
 * Il link vale una volta sola e scade; il server conserva solo l'hash del token.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import CircularProgress from "@mui/material/CircularProgress";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import { DgGlassIcon, WordmarkText } from "src/components/Logo";
import { authErrorMessage } from "src/utils/authErrors";
import { deviceHeaders } from "src/utils/device";
import "./auth-page.css";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const RULES = [
  ["Almeno 8 caratteri", (p) => p.length >= 8],
  ["Diversa da password comuni come «12345678»", (p) => p.length >= 8 && !/^(?:1234567890?|12345678|password1?|qwertyuiop)$/i.test(p)],
];

function formatDate(iso) {
  try { return new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

export function Component() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [problem, setProblem] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    document.title = "Imposta la password | doveguardarlo";
    fetch(`${API_URL}/api/auth/invite/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(authErrorMessage(res.status, data, "Questo link non è valido."));
        setInfo(data);
      })
      .catch((err) => setProblem(err.message));
  }, [token]);

  const valid = RULES.every(([, ok]) => ok(password)) && password === confirm;

  const submit = async (event) => {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/auth/invite/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceHeaders() },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(authErrorMessage(res.status, data, "Non è stato possibile completare l'operazione."));
      localStorage.setItem("user_token", data.token);
      localStorage.removeItem("admin_token");
      window.dispatchEvent(new Event("flixit-auth-changed"));
      setDone(true);
      const admin = ["admin", "superadmin"].includes(data.user?.role);
      window.setTimeout(() => window.location.assign(admin ? "/account" : "/"), 1200);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const isAccess = info?.kind === "access";

  return (
    <main className="ap" data-testid="invite-page">
      <div className="ap__wall" aria-hidden="true"><div className="ap__wall-shade" /><div className="ap__glow" /></div>
      <header className="ap__top">
        <Link to="/" className="ap__back" aria-label="Torna al sito"><ArrowBackRoundedIcon sx={{ fontSize: 20 }} /><span>Torna al sito</span></Link>
        <Link to="/" className="ap__brand" aria-label="doveguardarlo, home"><DgGlassIcon size={38} /><WordmarkText size={20} /></Link>
      </header>
      <div className="ap__layout ap__layout--single">
        <section className="ap__card" aria-labelledby="invite-title">
          {!info && !problem ? <CircularProgress size={28} aria-label="Verifica del link" sx={{ color: "#fff" }} /> : null}

          {problem ? (
            <>
              <h1 id="invite-title" className="ap__title">Link non valido</h1>
              <div className="ap__alert is-error" role="alert" data-testid="invite-error"><ErrorOutlineRoundedIcon /><span>{problem}</span></div>
              <p className="ap__sub">Chiedi un nuovo link a chi te l'ha mandato. Se hai già un account, <Link to="/accedi">accedi</Link>.</p>
            </>
          ) : null}

          {info && !problem ? (
            <>
              <h1 id="invite-title" className="ap__title">{isAccess ? "Scegli una nuova password" : `Benvenuto${info.name ? `, ${info.name}` : ""}`}</h1>
              <p className="ap__sub">
                {isAccess ? "Imposta la password per " : "Il tuo account su doveguardarlo è pronto: scegli la password per "}
                <strong>{info.email}</strong>. Il link scade il {formatDate(info.expires_at)}.
              </p>
              {info.role === "admin" ? <p className="ap__sub">Sei stato invitato come amministratore del sito.</p> : null}
              {error ? <div className="ap__alert is-error" role="alert"><ErrorOutlineRoundedIcon /><span>{error}</span></div> : null}
              {done ? <div className="ap__alert is-success" role="status" data-testid="invite-done"><CheckCircleRoundedIcon /><span>Fatto, sei dentro.</span></div> : null}
              {!done ? (
                <form className="ap__form" onSubmit={submit} data-testid="invite-form">
                  <input type="email" value={info.email} autoComplete="username" readOnly hidden />
                  <label className="ap__field">
                    <span>Password</span>
                    <input type="password" value={password} required minLength={8} autoComplete="new-password" autoFocus onChange={(e) => setPassword(e.target.value)} data-testid="invite-password" />
                  </label>
                  <label className="ap__field">
                    <span>Ripeti la password</span>
                    <input type="password" value={confirm} required autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} data-testid="invite-confirm" />
                  </label>
                  <ul className="ap__rules" aria-label="Requisiti della password">
                    {RULES.map(([label, ok]) => <li key={label} className={ok(password) ? "is-ok" : ""}>{label}</li>)}
                    <li className={confirm && password === confirm ? "is-ok" : ""}>Le due password coincidono</li>
                  </ul>
                  <button type="submit" className="ap__submit" disabled={saving || !valid} data-testid="invite-submit">
                    {saving ? <CircularProgress size={20} sx={{ color: "#09090c" }} /> : isAccess ? "Salva la password" : "Crea l'account"}
                  </button>
                </form>
              ) : null}
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
