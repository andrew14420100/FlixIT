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
import { DgGlassIcon, WordmarkText } from "src/components/Logo";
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
  const [showPassword, setShowPassword] = useState(false);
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
      if (!isRegister) {
        // Account creati dall'amministratore: al primo accesso basta l'email.
        const firstRes = await fetch(`${API_URL}/api/auth/first-access`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const firstData = await firstRes.json().catch(() => ({}));
        if (firstRes.status === 403 && firstData.detail?.code === "banned") {
          throw new Error(`Account sospeso${firstData.detail.reason ? `: ${firstData.detail.reason}` : ""}. Contatta l'assistenza.`);
        }
        if (firstRes.ok && firstData?.eligible && firstData?.token) {
          storeSession(firstData, true);
          setAlert({ type: "success", text: "Account riconosciuto: ora crea la tua password." });
          finish();
          return;
        }
        if (!password) throw new Error("Inserisci la password.");
      }

      const res = await fetch(`${API_URL}/api/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isRegister ? { email, password, name } : { email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.detail?.code === "banned") {
        throw new Error(`Account sospeso${data.detail.reason ? `: ${data.detail.reason}` : ""}. Contatta l'assistenza.`);
      }
      if (!res.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : isRegister ? "Non è stato possibile creare l'account." : "Email o password non corrette.");
      }
      storeSession(data, false);
      setAlert({ type: "success", text: isRegister ? "Account creato, benvenuto!" : "Accesso effettuato, bentornato!" });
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
          <DgGlassIcon size={38} />
          <WordmarkText size={20} />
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
              <span>{alert.text}</span>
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
                  minLength={isRegister ? 6 : undefined}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isRegister ? "Almeno 6 caratteri" : "La tua password"}
                  data-testid="auth-page-password"
                />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Nascondi password" : "Mostra password"}>
                  {showPassword ? <VisibilityOffRoundedIcon /> : <VisibilityRoundedIcon />}
                </button>
              </div>
            </label>

            <button type="submit" className="ap__submit" disabled={saving} data-testid="auth-page-submit">
              {saving ? <CircularProgress size={20} sx={{ color: "#09090c" }} /> : isRegister ? "Crea account" : "Accedi"}
            </button>
          </form>

          <p className="ap__switch">
            {isRegister ? "Hai già un account?" : "Non hai un account?"}{" "}
            <Link to={switchHref} replace>{isRegister ? "Accedi" : "Creane uno gratis"}</Link>
          </p>
        </section>
      </div>
    </main>
  );
}

Component.displayName = "AuthPage";
export default Component;
