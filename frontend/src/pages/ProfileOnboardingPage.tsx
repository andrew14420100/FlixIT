// @ts-nocheck
/**
 * Onboarding prima registrazione, stile «Chi sta guardando?»: scegli nome
 * profilo e icona, salvati sull'account e usati subito in header e profilo.
 * Ci si arriva dopo la registrazione (o al primo accesso se era stato
 * interrotto); «Salta per ora» chiude l'onboarding senza bloccare nulla.
 * Gli account già esistenti non passano mai da qui (flag backend).
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import CircularProgress from "@mui/material/CircularProgress";
import { Wordmark } from "src/components/Logo";
import ProfileAvatarPicker from "src/components/profile/ProfileAvatarPicker";
import { avatarById, avatarColor, avatarSrc } from "src/config/avatars";
import { useCurrentUser } from "src/hooks/useCurrentUser";
import { needsProfileSetup, saveProfile } from "src/utils/profile";
import "src/components/profile/profile.css";

function safeNext(search) {
  const next = new URLSearchParams(search).get("next") || "/";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/benvenuto") ? next : "/";
}

export function Component() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(`?${params.toString()}`);
  const { user, refresh } = useCurrentUser();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("red");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    document.title = "Il tuo profilo · doveguardarlo";
  }, []);

  // Precompila con quanto già sull'account (nome dato in registrazione).
  useEffect(() => {
    if (!user || touched) return;
    setName(user.name || "");
    if (avatarById(user.profileImage)) setAvatar(user.profileImage);
  }, [user, touched]);

  // Non loggato: si registra/accede. Onboarding già fatto: si va avanti.
  useEffect(() => {
    if (user === null) navigate(`/registrati?next=${encodeURIComponent("/benvenuto")}`, { replace: true });
    else if (user && !needsProfileSetup(user)) navigate(next, { replace: true });
  }, [user, next, navigate]);

  const finish = async (skip) => {
    setSaving(true);
    setError(null);
    try {
      await saveProfile(
        skip
          ? { completeSetup: true }
          : { name: name.trim(), profileImage: avatar, completeSetup: true }
      );
      await refresh(true).catch(() => {});
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message || "Salvataggio non riuscito, riprova.");
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <main className="pob" data-testid="profile-onboarding-loading">
        <CircularProgress sx={{ color: "#e50914", margin: "auto" }} />
      </main>
    );
  }

  const chosen = avatarById(avatar);
  return (
    <main
      className="pob"
      data-testid="profile-onboarding"
      style={{ "--pob-color": avatarColor(avatar) }}
    >
      <div className="pob__glow" aria-hidden="true" />
      <Link to="/" className="pob__brand" aria-label="doveguardarlo, home">
        <Wordmark height={38} testId="onboarding-logo" />
      </Link>

      <div className="pob__card">
        <header className="pob__head">
          <span className="pob__eyebrow">Benvenuto su doveguardarlo</span>
          <h1 className="pob__title">Chi sta guardando?</h1>
          <p className="pob__sub">
            Scegli il nome e l'icona del tuo profilo: li vedrai in alto a destra
            e nella pagina Account, e potrai cambiarli quando vuoi.
          </p>
        </header>

        <div className="pob__preview" aria-live="polite">
          <img
            className="pob__preview-img"
            src={avatarSrc(avatar)}
            alt={chosen ? `Icona ${chosen.label}` : ""}
            data-testid="onboarding-preview-avatar"
          />
          <span className="pob__preview-name" data-testid="onboarding-preview-name">
            {name.trim() || "Il tuo nome"}
          </span>
        </div>

        <div className="pob__field">
          <label htmlFor="pob-name">Nome profilo</label>
          <input
            id="pob-name"
            type="text"
            value={name}
            maxLength={40}
            autoComplete="nickname"
            placeholder="Come vuoi farti chiamare?"
            data-testid="onboarding-name"
            onChange={(e) => {
              setTouched(true);
              setName(e.target.value);
            }}
          />
          <small>È il nome che compare nel menu del tuo account.</small>
        </div>

        <section className="pob__panel" aria-labelledby="pob-avatar-title">
          <h2 id="pob-avatar-title">Scegli la tua icona</h2>
          <ProfileAvatarPicker
            value={avatar}
            onChange={(id) => {
              setTouched(true);
              setAvatar(id);
            }}
          />
        </section>

        {error ? (
          <div className="pob__error" role="alert" data-testid="onboarding-error">
            {error}
          </div>
        ) : null}

        <div className="pob__actions">
          <button
            type="button"
            className="pob__skip"
            disabled={saving}
            data-testid="onboarding-skip"
            onClick={() => finish(true)}
          >
            Salta per ora
          </button>
          <button
            type="button"
            className="pob__continue"
            disabled={saving || !name.trim()}
            data-testid="onboarding-continue"
            onClick={() => finish(false)}
          >
            {saving ? "Salvataggio…" : "Continua"}
          </button>
        </div>
      </div>
    </main>
  );
}

Component.displayName = "ProfileOnboardingPage";
export default Component;
