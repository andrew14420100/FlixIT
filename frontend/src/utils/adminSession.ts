const ADMIN_SESSION_KEY = "flixit_admin_session_nonce";
const ADMIN_SESSION_CREATED_KEY = "flixit_admin_session_created_at";

function randomHex(bytes = 32) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function createAdminSessionNonce() {
  return randomHex(32);
}

export function seedAdminSession(storage, nonce) {
  if (!storage || !nonce) return false;
  try {
    storage.setItem(ADMIN_SESSION_KEY, nonce);
    storage.setItem(ADMIN_SESSION_CREATED_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export function activeAdminSessionNonce() {
  try {
    return sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

export function isActiveAdminSessionNonce(nonce) {
  if (!/^[a-f0-9]{64}$/i.test(String(nonce || ""))) return false;
  const active = activeAdminSessionNonce();
  if (!active || active.length !== nonce.length) return false;

  // Constant-work comparison: this nonce is not an auth secret, but avoid an
  // early-exit comparison because it costs nothing and keeps validation tidy.
  let mismatch = 0;
  for (let index = 0; index < active.length; index += 1) {
    mismatch |= active.charCodeAt(index) ^ String(nonce).charCodeAt(index);
  }
  return mismatch === 0;
}

export function adminSessionBase(nonce = activeAdminSessionNonce()) {
  return nonce ? `/admin/${nonce}` : "";
}

export function clearAdminSession() {
  try {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_SESSION_CREATED_KEY);
  } catch {}
}

/** Apre il pannello admin in una nuova scheda con il proprio codice di sessione
 *  (scritto solo nel sessionStorage di quella scheda). Usato da menu del profilo e pagina Account. */
export function openAdminPanel() {
  const userToken = localStorage.getItem("user_token");
  if (userToken) localStorage.setItem("admin_token", userToken);
  const nonce = createAdminSessionNonce();
  const target = window.location.origin + "/admin/" + nonce;
  // Nessuna feature da popup: i browser lo trattano come una normale nuova scheda.
  const adminTab = window.open("about:blank", "_blank");
  if (!adminTab) return false;
  try {
    seedAdminSession(adminTab.sessionStorage, nonce);
    adminTab.opener = null;
    adminTab.location.replace(target);
    adminTab.focus?.();
    return true;
  } catch {
    try { adminTab.close(); } catch {}
    return false;
  }
}
