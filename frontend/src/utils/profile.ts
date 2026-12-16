// @ts-nocheck
/**
 * Salvataggio profilo (nome + icona) condiviso da onboarding e pagina
 * Account: scrive sul backend, aggiorna la copia locale dell'utente e
 * avvisa l'header, che così mostra subito nuova icona e nome.
 */
import { userToken } from "src/hooks/useCurrentUser";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const USER_CACHE_KEY = "flixit_current_user_v1";

export function cacheCurrentUser(user) {
  try {
    const token = userToken();
    if (!token || !user) return;
    localStorage.setItem(
      USER_CACHE_KEY,
      JSON.stringify({ tokenMarker: token.slice(-16), savedAt: Date.now(), user })
    );
  } catch {}
  try {
    window.dispatchEvent(new Event("flixit-auth-changed"));
  } catch {}
}

export async function saveProfile({ name, profileImage, completeSetup = false }) {
  const body = {};
  if (name !== undefined) body.name = name;
  if (profileImage !== undefined) body.profileImage = profileImage;
  if (completeSetup) body.profile_setup_completed = true;
  const res = await fetch(`${API_URL}/api/auth/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken()}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.detail === "string" ? data.detail : data.detail?.message || "Salvataggio non riuscito, riprova."
    );
  }
  cacheCurrentUser(data);
  return data;
}

/** L'onboarding va mostrato solo a chi si è appena registrato (flag false
 *  esplicito dal backend); gli account esistenti non lo vedono mai. */
export const needsProfileSetup = (user) => Boolean(user) && user.profile_setup_completed === false;
