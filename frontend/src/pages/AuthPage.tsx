// @ts-nocheck
/**
 * Pagine «Accedi» e «Crea account»: una pagina vera (non una finestra),
 * con muro di locandine animato, logo del sito e modulo in vetro.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import CircularProgress from "@mui/material/CircularProgress";
import VisibilityRoundedIcon from "@mui/icons-material/VisibilityRounded";
import VisibilityOffRoundedIcon from "@mui/icons-material/VisibilityOffRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import BookmarkRoundedIcon from "@mui/icons-material/BookmarkRounded";
import NotificationsActiveRoundedIcon from "@mui/icons-material/NotificationsActiveRounded";
import { Wordmark } from "src/components/Logo";
import { TELEGRAM_CHAT } from "src/components/telegram/telegramLinks";
import { authErrorMessage, needsOtp } from "src/utils/authErrors";
import { deviceHeaders } from "src/utils/device";
import "./auth-page.css";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const HOME_CACHE_KEY = "flix-home-bootstrap-v12-solo-piattaforme";

/** Locandine per lo sfondo, prese dalla home già salvata nel browser. */
function cachedPosters(limit = 24) {
  try {
    const cached = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || "null");
    const rows = cached?.data?.rows || cached?.rows || [];
    const seen = new Set();
    const posters = [];
    for (const row of rows) {
      for (const item of row?.items || []) {
        const path = item?.poster_path;
        if (typeof path === "string" && path.startsWith("/") && !seen.has(path)) {
          seen.add(path);
          posters.push(`https://image.tmdb.org/t/p/w342${path}`);
          if (posters.length >= limit) return posters;
        }
      }
    }
    return posters;
  } catch {
    return [];
  }
}

function safeNext(search) {
  const next = new URLSearchParams(search).get("next") || "/";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/accedi") && !next.startsWith("/registrati")
    ? next
    : "/";
}

export function Component() {
  const location = useLocation();
  const navigate = useNavigate();
  const isRegister = location.pathname.startsWith("/registrati");
  const next = safeNext(location.search);
  const [posters, setPosters] = useState(() => cachedPosters(24));

  // Prima visita (niente home salvata): locandine dalle tendenze del sito.
  useEffect(() => {
    if (posters.length >= 12) return undefined;
    const controller = new AbortController();
    fetch(`${API_URL}/api/public/tmdb/trending/movie`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = (data?.items || data?.results || [])
          .map((item) => item?.poster_path)
          .filter((path) => typeof path === "string" && path.startsWith("/"))
          .slice(0, 24)
          .map((path) => `https://image.tmdb.org/t/p/w342${path}`);
        if (list.length) setPosters(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [askOtp, setAskOtp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState(null);
  const firstField = useRef(null);

  useEffect(() => {
    document.title = (isRegister ? "Crea account" : "Accedi") + " · doveguardarlo";
    setAlert(null);
    setPassword("");
    const timer = window.setTimeout(() => firstField.current?.focus({ preventScroll: true }), 250);
    return () => window.clearTimeout(timer);
  }, [isRegister]);

  // Già dentro? Si torna dove si era.
  useEffect(() => {
    if (localStorage.getItem("user_token")) navigate(next, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const storeSession = (data, firstAccess = false) => {
    localStorage.setItem("user_token", data.token);
    if (firstAccess) sessionStorage.setItem("flixit_first_access", "1");
    window.dispatchEvent(new Event("flixit-auth-changed"));
  };

  const finish = () => window.setTimeout(() => window.location.assign(next), 650);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setAlert(null);
    try {
      const res = await fetch(`${API_URL}/api/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceHeaders() },
        body: JSON.stringify(isRegister ? { email, password, name } : { email, password, otp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!isRegister && needsOtp(res.status, data)) {
        // Password giusta, account con verifica in due passaggi: serve il codice dell'app.
        setAskOtp(true);
        setAlert({ type: "info", text: "Inserisci il codice a 6 cifre dell'app di autenticazione." });
        return;
      }
      if (!res.ok) {
        if (data?.detail?.code === "device_limit") {
          // Limite dispositivi del piano: messaggio dedicato con link a Premium.
          setAlert({ type: "error", text: data.detail.message, premium: true });
          return;
        }
        throw new Error(authErrorMessage(res.status, data, isRegister ? "Non è stato possibile creare l'account." : "Email o password non corrette."));
      }
      storeSession(data, false);
      // Prima registrazione (o onboarding interrotto): scegli nome e icona.
      // Gli account esistenti hanno il flag a true e non lo vedono mai.
      if (isRegister || data.user?.profile_setup_completed === false) {
        setAlert({ type: "success", text: "Account creato, benvenuto! Ora crea il tuo profilo." });
        window.setTimeout(
          () => window.location.assign("/benvenuto" + (next !== "/" ? `?next=${encodeURIComponent(next)}` : "")),
          650
        );
        return;
      }
      setAlert({ type: "success", text: "Accesso effettuato, bentornato!" });
      finish();
    } catch (err) {
      setAlert({ type: "error", text: err.message || "Qualcosa è andato storto, riprova." });
    } finally {
      setSaving(false);
    }
  };

  const switchTo = isRegister ? "/accedi" : "/registrati";
  const switchHref = switchTo + (next !== "/" ? `?next=${encodeURIComponent(next)}` : "");
  const wall = posters.length ? [...posters, ...posters] : [];

  return (
    <main className="ap" data-testid="auth-page">
      <div className="ap__wall" aria-hidden="true">
        {wall.length ? (
          <div className="ap__wall-grid">
            {wall.map((src, index) => (
              <img key={index} src={src} alt="" loading={index < 12 ? "eager" : "lazy"} decoding="async" />
            ))}
          </div>
        ) : null}
        <div className="ap__wall-shade" />
        <div className="ap__glow" />
      </div>

      <header className="ap__top">
        <Link to={next} className="ap__back" aria-label="Torna al sito">
          <ArrowBackRoundedIcon sx={{ fontSize: 20 }} />
          <span>Torna al sito</span>
        </Link>
        <Link to="/" className="ap__brand" aria-label="doveguardarlo, home">
          <Wordmark height={38} testId="auth-logo" />
        </Link>
      </header>

      <div className="ap__layout">
        <section className="ap__intro">
          <h1 className="ap__headline">
            {isRegister ? (
              <>Il tuo cinema,<br /><span>sempre a portata.</span></>
            ) : (
              <>Bentornato.<br /><span>Cosa guardi stasera?</span></>
            )}
          </h1>
          <ul className="ap__perks">
            <li><PlaceRoundedIcon /> <span><strong>Dove guardarlo</strong>: tutte le piattaforme italiane per ogni titolo</span></li>
            <li><BookmarkRoundedIcon /> <span><strong>La mia lista</strong> per salvare quello che vuoi vedere</span></li>
            <li><NotificationsActiveRoundedIcon /> <span><strong>Notifiche</strong> sulle novità del sito</span></li>
          </ul>
        </section>

        <section className="ap__card" aria-labelledby="ap-title">
          <div className="ap__tabs" role="tablist" aria-label="Accedi o crea account">
            <span className={"ap__tabs-pill" + (isRegister ? " is-right" : "")} aria-hidden="true" />
            <Link to={"/accedi" + (next !== "/" ? `?next=${encodeURIComponent(next)}` : "")} replace role="tab" aria-selected={!isRegister} className={!isRegister ? "is-active" : ""}>Accedi</Link>
            <Link to={"/registrati" + (next !== "/" ? `?next=${encodeURIComponent(next)}` : "")} replace role="tab" aria-selected={isRegister} className={isRegister ? "is-active" : ""}>Crea account</Link>
          </div>

          <h2 id="ap-title" className="ap__title">{isRegister ? "Crea il tuo account" : "Accedi al tuo account"}</h2>
          <p className="ap__sub">{isRegister ? "Gratis, in pochi secondi." : "Ritrova la tua lista e le tue notifiche."}</p>

          {alert ? (
            <div className={"ap__alert is-" + alert.type} role="alert" data-testid="auth-page-alert">
              {alert.type === "success" ? <CheckCircleRoundedIcon /> : <ErrorOutlineRoundedIcon />}
              <span>{alert.text}{alert.premium ? <> <Link to="/premium" data-testid="auth-device-limit-premium">Vedi i piani Premium</Link></> : null}</span>
            </div>
          ) : null}

          <form className="ap__form" onSubmit={submit} key={isRegister ? "r" : "l"} data-testid="auth-page-form">
            {isRegister ? (
              <label className="ap__field">
                <span>Nome</span>
                <input ref={firstField} type="text" value={name} required autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="Come ti chiami?" data-testid="auth-page-name" />
              </label>
            ) : null}
            <label className="ap__field">
              <span>Email</span>
              <input ref={isRegister ? undefined : firstField} type="email" value={email} required autoComplete="email" inputMode="email" onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" data-testid="auth-page-email" />
            </label>
            <label className="ap__field">
              <span>Password</span>
              <div className="ap__password">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  required={isRegister}
                  minLength={isRegister ? 8 : undefined}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isRegister ? "Almeno 8 caratteri" : "La tua password"}
                  data-testid="auth-page-password"
                />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Nascondi password" : "Mostra password"}>
                  {showPassword ? <VisibilityOffRoundedIcon /> : <VisibilityRoundedIcon />}
                </button>
              </div>
            </label>

            {askOtp && !isRegister ? (
              <label className="ap__field">
                <span>Codice di verifica</span>
                <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={otp} required onChange={(e) => setOtp(e.target.value.trim())}
                  placeholder="6 cifre, oppure un codice di recupero" data-testid="auth-page-otp" />
              </label>
            ) : null}
            <button type="submit" className="ap__submit" disabled={saving} data-testid="auth-page-submit">
              {saving ? <CircularProgress size={20} sx={{ color: "#09090c" }} /> : isRegister ? "Crea account" : "Accedi"}
            </button>
          </form>

          {!isRegister ? (
            <div className="ap__forgot">
              <button
                type="button"
                className="ap__forgot-toggle"
                aria-expanded={showForgot}
                aria-controls="ap-forgot-panel"
                onClick={() => setShowForgot((value) => !value)}
                data-testid="auth-forgot-toggle"
              >
                Password dimenticata?
              </button>
              {showForgot ? (
                <div className="ap__forgot-panel" id="ap-forgot-panel" data-testid="auth-forgot-panel">
                  <p>
                    Il recupero automatico via email <strong>non è ancora attivo</strong>: non ti mandiamo
                    nessun link di reset. Se sei già dentro su un altro dispositivo, cambia la password da
                    Account → Sicurezza. Altrimenti scrivici nella{" "}
                    <a href={TELEGRAM_CHAT} target="_blank" rel="noopener noreferrer">chat Telegram</a>{" "}
                    indicando l'email dell'account: ti aiutiamo a rientrare.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <p className="ap__legal">
            {isRegister ? "Creando l'account accetti i " : "Accedendo accetti i "}
            <Link to="/termini">Termini di utilizzo</Link>
            {" e l'"}<Link to="/privacy">informativa privacy</Link>.
          </p>

          <p className="ap__switch">
            {isRegister ? "Hai già un account?" : "Non hai un account?"}{" "}
            <Link to={switchHref} replace>{isRegister ? "Accedi" : "Creane uno gratis"}</Link>
          </p>
        </section>
      </div>

      <footer className="ap__foot">
        <Link to="/termini">Termini</Link>
        <span aria-hidden="true">·</span>
        <Link to="/privacy">Privacy e cookie</Link>
        <span aria-hidden="true">·</span>
        <span>doveguardarlo © {new Date().getFullYear()}</span>
      </footer>
    </main>
  );
}

Component.displayName = "AuthPage";
export default Component;
