// @ts-nocheck
import { useEffect, useState } from "react";
import { fetchMyList } from "src/utils/userLibrary";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CircularProgress from "@mui/material/CircularProgress";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import BookmarkBorderIcon from "@mui/icons-material/BookmarkBorder";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import SupportAgentOutlinedIcon from "@mui/icons-material/SupportAgentOutlined";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TicketsPanel from "src/components/support/TicketsPanel";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import SecurityPanel from "src/components/security/SecurityPanel";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import { useAuthModal } from "src/store/authModal";
import { useCurrentUser, userToken, premiumLabel, fmtDate } from "src/hooks/useCurrentUser";
import { avatarSrc } from "src/config/avatars";
import ProfileAvatarPicker from "src/components/profile/ProfileAvatarPicker";
import { needsProfileSetup, saveProfile } from "src/utils/profile";
import "./account-page.css";
import { MAIN_PATH } from "src/constant";
import { openAdminPanel } from "src/utils/adminSession";
import { deviceHeaders, logoutEverywhere } from "src/utils/device";
import DevicesOtherRoundedIcon from "@mui/icons-material/DevicesOtherRounded";
import { getQualityPref, QUALITY_EVENT, setQualityPref, type QualityPref } from "src/utils/qualityPreference";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
const authHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${userToken()}` });
const NAV = [
  { id: "profile", label: "Il mio profilo", hint: "Nome e icona", Icon: PersonOutlineIcon },
  { id: "list", label: "La mia lista", hint: "Titoli salvati", Icon: BookmarkBorderIcon },
  { id: "watching", label: "Continua a guardare", hint: "Riprendi da dove eri", Icon: PlayCircleOutlineIcon },
  { id: "settings", label: "Impostazioni", hint: "Password e qualità video", Icon: SettingsOutlinedIcon },
  { id: "security", label: "Sicurezza", hint: "Verifica in due passaggi e sessioni", Icon: ShieldOutlinedIcon },
  { id: "notifications", label: "Notifiche", hint: "Preferenze e avvisi", Icon: NotificationsNoneIcon },
  { id: "subscription", label: "Abbonamento", hint: "Stato Premium e pagamenti", Icon: WorkspacePremiumIcon },
  { id: "support", label: "Assistenza", hint: "I tuoi ticket", Icon: SupportAgentOutlinedIcon },
];

export const cardSx = { p: { xs: 2.5, md: 3.5 }, borderRadius: "20px", bgcolor: "rgba(15,15,18,0.9)", border: "1px solid rgba(255,255,255,0.08)", backdropFilter: "blur(24px)" };
export const inputSx = { width: "100%", height: 48, px: 2, borderRadius: "12px", color: "#fff", fontSize: 15, fontFamily: "'Inter', sans-serif", outline: "none", bgcolor: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", transition: "border-color 200ms ease, box-shadow 200ms ease", "&::placeholder": { color: "#666" }, "&:focus": { borderColor: "#E50914", boxShadow: "0 0 0 3px rgba(229,9,20,0.25)" } };
export const btnSx = { height: 46, px: 3, borderRadius: "12px", border: "none", cursor: "pointer", color: "#fff", bgcolor: "#E50914", fontFamily: "var(--flixit-font)", fontWeight: 700, fontSize: 13, transition: "background-color 200ms ease, transform 150ms ease", "&:hover": { bgcolor: "#F6121D" }, "&:active": { transform: "scale(0.98)" }, "&:disabled": { opacity: 0.5, cursor: "not-allowed" } };
const rowSx = { display: "flex", alignItems: "center", gap: 1.5, width: "100%", px: 1.5, py: 1.2, border: "none", borderRadius: "12px", cursor: "pointer", textAlign: "left", bgcolor: "transparent", color: "#fff", fontFamily: "'Inter', sans-serif", transition: "background-color 160ms ease, transform 160ms ease", "&:hover": { bgcolor: "rgba(255,255,255,0.07)", transform: "translateX(2px)" } };

function SectionTitle({ children, sub }) {
  return (
    <div className="acc-card__head">
      <h2 className="acc-card__title">{children}</h2>
      {sub ? <p className="acc-card__sub">{sub}</p> : null}
    </div>
  );
}

function Notice({ kind, text }) {
  if (!text) return null;
  return <div role="alert" data-testid={`account-${kind}`} className={`acc-notice acc-notice--${kind === "success" ? "success" : "error"}`}>{text}</div>;
}

function PosterGrid({ items, empty, onOpen, progress }) {
  if (!items.length) return <Typography data-testid="account-empty" sx={{ color: "#666", fontSize: 14 }}>{empty}</Typography>;
  return (
    <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)", md: "repeat(5, 1fr)", lg: "repeat(6, 1fr)" } }}>
      {items.map((it) => (
        <Box key={`${it.media_type}-${it.media_id}`} onClick={() => onOpen(it)} data-testid={`account-item-${it.media_id}`}
          sx={{ position: "relative", aspectRatio: progress ? "16/9" : "2/3", borderRadius: "10px", overflow: "hidden", bgcolor: "#09090c", cursor: "pointer", transition: "transform 200ms ease, box-shadow 200ms ease", "&:hover": { transform: "scale(1.04)", boxShadow: "0 16px 40px rgba(0,0,0,0.6)" } }}>
          {(progress ? it.backdrop_path : it.poster_path) && <img src={`${TMDB_IMG}${progress ? it.backdrop_path : it.poster_path}`} alt={it.title} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
          <Box sx={{ position: "absolute", inset: 0, background: "linear-gradient(0deg, rgba(0,0,0,0.85) 0%, transparent 55%)" }} />
          <Typography noWrap sx={{ position: "absolute", left: 10, right: 10, bottom: progress ? 12 : 8, color: "#fff", fontSize: 13, fontWeight: 600 }}>{it.title}</Typography>
          {progress && it.duration > 0 && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 4, bgcolor: "rgba(255,255,255,0.2)" }}><Box sx={{ width: `${Math.min(100, (it.progress / it.duration) * 100)}%`, height: "100%", bgcolor: "#E50914" }} /></Box>}
        </Box>
      ))}
    </Box>
  );
}

function ProfileSection({ user, onSaved }) {
  const [name, setName] = useState(user.name || "");
  const [avatar, setAvatar] = useState(user.profileImage || "red");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const dirty = name.trim() !== (user.name || "") || avatar !== (user.profileImage || "red");
  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      await saveProfile({ name: name.trim(), profileImage: avatar, completeSetup: true });
      setMsg(["success", "Profilo aggiornato: nome e icona sono già attivi in alto a destra."]);
      onSaved(true);
    } catch (err) {
      setMsg(["error", err.message || "Salvataggio non riuscito"]);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="acc-card" data-testid="account-section-profile">
      <SectionTitle sub="Nome e icona del tuo profilo: compaiono nel menu in alto a destra e qui in Account.">Il mio profilo</SectionTitle>
      <Notice kind={msg?.[0]} text={msg?.[1]} />
      <div className="acc-two-col acc-two-col--profile">
        <div className="acc-profile__identity">
          <img className="acc-profile__preview" src={avatarSrc(avatar)} alt="" data-testid="profile-preview-avatar" />
          <div className="acc-profile__name">
            <label className="acc-label" htmlFor="acc-profile-name">Nome profilo</label>
            <input id="acc-profile-name" className="acc-input" type="text" value={name} maxLength={40}
              autoComplete="nickname" placeholder="Come vuoi farti chiamare?" data-testid="profile-name-input"
              onChange={(e) => setName(e.target.value)} />
            <small>È il nome che vedono gli altri nel menu del tuo account. L'email resta {user.email}.</small>
          </div>
        </div>
        <div>
          <span className="acc-label">La tua icona</span>
          <ProfileAvatarPicker value={avatar} onChange={setAvatar} />
        </div>
      </div>
      <div className="acc-profile__actions">
        <button type="button" className="acc-btn" onClick={save} disabled={saving || !dirty || !name.trim()} data-testid="avatar-save">
          {saving ? "Salvataggio…" : "Salva profilo"}
        </button>
        {dirty ? <span className="acc-profile__dirty">Hai modifiche non salvate.</span> : null}
      </div>
    </section>
  );
}

function SettingsSection({ user, onSaved }) {
  const [pwd, setPwd] = useState({ current: "", next: "", confirm: "" });
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const submit = async (body, okText) => {
    setSaving(true); setMsg(null);
    const res = await fetch(`${API_URL}/api/auth/profile`, { method: "PUT", headers: authHeaders(), body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg(["error", typeof data.detail === "string" ? data.detail : data.detail?.message || "Operazione non riuscita"]);
    if (data.token) localStorage.setItem("user_token", data.token);
    setMsg(["success", okText]); onSaved();
  };
  return (
    <Box className="acc-card" data-testid="account-section-settings">
      <SectionTitle sub="Password e accesso. Nome e icona si cambiano in «Il mio profilo».">Impostazioni</SectionTitle>
      <Notice kind={msg?.[0]} text={msg?.[1]} />
      <Typography sx={{ color: "#A3A3A3", fontSize: 12.5, mb: 1, textTransform: "uppercase", letterSpacing: "0.08em" }}>Cambia password</Typography>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <Box component="input" type="password" autoComplete="current-password" aria-label="Password attuale" value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} placeholder="Password attuale" data-testid="settings-password-current" sx={{ ...inputSx, gridColumn: { md: "1 / -1" } }} />
        <Box component="input" type="password" autoComplete="new-password" aria-label="Nuova password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} placeholder="Nuova password (almeno 8 caratteri)" data-testid="settings-password-input" sx={inputSx} />
        <Box component="input" type="password" autoComplete="new-password" aria-label="Conferma la nuova password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} placeholder="Conferma nuova password" data-testid="settings-password-confirm" sx={inputSx} />
      </Box>
      {pwd.confirm && pwd.next !== pwd.confirm ? <Typography role="alert" sx={{ color: "#ff8a90", fontSize: 13, mt: 1 }}>Le due password non coincidono.</Typography> : null}
      <Box component="button" type="button" disabled={saving || !pwd.current || pwd.next.length < 8 || pwd.next !== pwd.confirm} onClick={() => submit({ password: pwd.next, current_password: pwd.current }, "Password aggiornata: le altre sessioni sono state chiuse").then(() => setPwd({ current: "", next: "", confirm: "" }))} data-testid="settings-password-save" sx={{ ...btnSx, mt: 2 }}>Aggiorna password</Box>
      <Typography sx={{ color: "#666", fontSize: 12.5, mt: 1 }}>Email: {user.email}</Typography>
    </Box>
  );
}

const QUALITY_OPTIONS: [QualityPref, string, string][] = [
  ["auto", "Automatica intelligente", "Adatta la qualità a schermo, connessione e dispositivo, e la alza appena le condizioni lo permettono."],
  ["max", "Massima qualità", "La risoluzione più alta che connessione e dispositivo reggono, fino al 4K quando la fonte lo offre."],
  ["saver", "Risparmio dati", "Anteprime in qualità ridotta e video della scheda fino a 720p: molti meno dati, utile in mobilità."],
];

function VideoQualitySection() {
  const [pref, setPref] = useState<QualityPref>(() => getQualityPref());
  useEffect(() => {
    const onChange = () => setPref(getQualityPref());
    window.addEventListener(QUALITY_EVENT, onChange);
    return () => window.removeEventListener(QUALITY_EVENT, onChange);
  }, []);
  return (
    <Box className="acc-card" data-testid="account-section-video-quality">
      <SectionTitle sub="Vale per i trailer e i video delle schede, su tutti i tuoi dispositivi.">Qualità dei trailer</SectionTitle>
      <Box role="radiogroup" aria-label="Qualità dei trailer" sx={{ display: "grid", gap: 1.2 }}>
        {QUALITY_OPTIONS.map(([value, label, hint]) => {
          const active = pref === value;
          return (
            <Box key={value} component="label" data-testid={`video-quality-${value}`} sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", p: 1.75, borderRadius: "14px", cursor: "pointer", border: "1px solid", borderColor: active ? "rgba(229,9,20,0.75)" : "rgba(255,255,255,0.1)", bgcolor: active ? "rgba(229,9,20,0.08)" : "rgba(255,255,255,0.03)", transition: "border-color 160ms ease, background-color 160ms ease", "&:hover": { borderColor: active ? "rgba(229,9,20,0.9)" : "rgba(255,255,255,0.22)" }, "&:focus-within": { boxShadow: "0 0 0 3px rgba(229,9,20,0.3)" } }}>
              <Box component="input" type="radio" name="video-quality" value={value} checked={active} onChange={() => { setPref(value); setQualityPref(value); }} sx={{ mt: "3px", accentColor: "#E50914", width: 18, height: 18, flexShrink: 0 }} />
              <Box>
                <Typography sx={{ color: "#fff", fontWeight: 600, fontSize: 15 }}>{label}{value === "auto" ? <Box component="span" sx={{ color: "#A3A3A3", fontWeight: 400 }}> · predefinita</Box> : null}</Typography>
                <Typography sx={{ color: "#A3A3A3", fontSize: 13, mt: 0.4, lineHeight: 1.45 }}>{hint}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

function NotificationsSection() {
  const [prefs, setPrefs] = useState(() => JSON.parse(localStorage.getItem("flixit_notif_prefs") || '{"news":true,"premium":true,"tickets":true}'));
  const [items, setItems] = useState([]);
  useEffect(() => { fetch(`${API_URL}/api/notifications`, { headers: authHeaders() }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setItems(d.items || [])).catch(() => {}); }, []);
  const toggle = (k) => { const n = { ...prefs, [k]: !prefs[k] }; setPrefs(n); localStorage.setItem("flixit_notif_prefs", JSON.stringify(n)); };
  const OPTS = [["news", "Novità e uscite", "Nuovi titoli e sezioni consigliate"], ["premium", "Abbonamento", "Scadenze, rinnovi e ricevute"], ["tickets", "Assistenza", "Risposte ai tuoi ticket"]];
  return (
    <Box className="acc-card" data-testid="account-section-notifications">
      <SectionTitle sub="Scegli cosa vuoi ricevere nella campanella.">Notifiche e preferenze</SectionTitle>
      <div className="acc-two-col">
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        {OPTS.map(([k, l, h]) => (
          <Box key={k} component="button" type="button" onClick={() => toggle(k)} data-testid={`notif-pref-${k}`} aria-pressed={prefs[k]} sx={{ ...rowSx, border: "1px solid rgba(255,255,255,0.06)", bgcolor: "rgba(255,255,255,0.02)" }}>
            <Box sx={{ flex: 1 }}><Typography sx={{ fontSize: 14.5, fontWeight: 600 }}>{l}</Typography><Typography sx={{ fontSize: 12.5, color: "#A3A3A3" }}>{h}</Typography></Box>
            <Box sx={{ width: 44, height: 24, borderRadius: 999, position: "relative", bgcolor: prefs[k] ? "#E50914" : "rgba(255,255,255,0.15)", transition: "background-color 200ms ease" }}>
              <Box sx={{ position: "absolute", top: 3, left: prefs[k] ? 23 : 3, width: 18, height: 18, borderRadius: "50%", bgcolor: "#fff", transition: "left 200ms ease" }} />
            </Box>
          </Box>
        ))}
      </Box>
      <Box>
      <Typography className="acc-subhead">Ultime notifiche</Typography>
      {items.length === 0 ? <Typography sx={{ color: "#666", fontSize: 14 }}>Nessuna notifica.</Typography> : items.slice(0, 8).map((n) => (
        <Box key={n.id} sx={{ py: 1.2, borderBottom: "1px solid rgba(255,255,255,0.06)" }}><Typography sx={{ fontSize: 14, fontWeight: 600, color: n.read ? "#A3A3A3" : "#fff" }}>{n.title}</Typography><Typography sx={{ fontSize: 12.5, color: "#777" }}>{n.body}</Typography></Box>
      ))}
      </Box>
      </div>
    </Box>
  );
}

const STATUS_IT = { paid: "Pagato", pending: "In attesa", refunded: "Rimborsato", failed: "Fallito", expired: "Scaduto", paid_test: "Collaudo Devnet", underpaid: "Importo insufficiente", invalid: "Non valido", duplicate: "Duplicato" };

function SubscriptionSection({ user }) {
  const navigate = useNavigate();
  const [payments, setPayments] = useState([]);
  useEffect(() => { fetch(`${API_URL}/api/premium/payments`, { headers: authHeaders() }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setPayments(d.items || [])).catch(() => {}); }, []);
  const active = user.is_premium;
  return (
    <Box className="acc-card" data-testid="account-section-subscription">
      <SectionTitle sub="Il tuo piano e lo storico dei pagamenti.">Abbonamento</SectionTitle>
      <Box sx={{ p: 2.5, borderRadius: "16px", background: active ? "linear-gradient(135deg, rgba(229,9,20,0.3), rgba(229,9,20,0.05))" : "rgba(255,255,255,0.03)", border: `1px solid ${active ? "rgba(229,9,20,0.4)" : "rgba(255,255,255,0.08)"}`, display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Box sx={{ width: 52, height: 52, borderRadius: "14px", display: "grid", placeItems: "center", bgcolor: active ? "#E50914" : "rgba(255,255,255,0.08)" }}><WorkspacePremiumIcon sx={{ color: "#fff", fontSize: 28 }} /></Box>
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography data-testid="subscription-status" sx={{ fontFamily: "var(--flixit-font)", fontWeight: 700, fontSize: 16, color: "#fff" }}>{premiumLabel(user)}</Typography>
          <Typography sx={{ color: "#A3A3A3", fontSize: 13, mt: 0.3 }}>{active ? (user.premium?.plan_name ? `Piano ${user.premium.plan_name}` : "Accesso completo alle sezioni Premium") : "Fino a 4K e download con Unlimited: novità subito, prime 24 ore solo per te."}</Typography>
        </Box>
        {user.role !== "superadmin" && <button type="button" onClick={() => navigate("/premium")} data-testid="subscription-upgrade" className={active ? "acc-btn acc-btn--white" : "acc-btn"}>{active ? "Estendi / cambia piano" : "Passa a Premium"}</button>}
      </Box>
      <Box data-testid="account-unlimited-cinema" sx={{ mt: 2, p: 2.2, borderRadius: "16px", border: "1px solid rgba(245,179,1,.4)", background: "rgba(245,179,1,.08)", display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
        <Box sx={{ flex: 1, minWidth: 220 }}><Typography sx={{ color: "#fff", fontWeight: 800 }}>Unlimited Cinema</Typography>
        <Typography sx={{ color: "#C9C9D3", fontSize: 13.5 }}>{user.role === "admin" || user.role === "superadmin" ? "Inclusa per admin: download 4K UHD MKV originale." : user.unlimited_cinema?.active ? `Attiva${user.unlimited_cinema.expiresAt ? ` fino al ${fmtDate(user.unlimited_cinema.expiresAt)}` : ""}: download 4K UHD MKV originale quando disponibile. Rinnovo manuale.` : "Opzione separata da 59,99 € in una sola rata annuale (12 mesi, rinnovo manuale) per il download 4K UHD MKV originale. Si attiva solo con Unlimited attivo; Unlimited include già 720p, 1080p e 2K."}</Typography></Box>
        {user.role !== "admin" && user.role !== "superadmin" && <button type="button" onClick={() => navigate("/premium")} className="acc-btn acc-btn--white">{user.unlimited_cinema?.active ? "Rinnova Cinema" : "Scopri Cinema"}</button>}
      </Box>
      <div className="acc-two-col" style={{ marginTop: 28 }}>
      <Box><DevicesSection /></Box>
      <Box>
      <Typography className="acc-subhead">Storico pagamenti</Typography>
      {payments.length === 0 ? <Typography sx={{ color: "#666", fontSize: 14 }} data-testid="payments-empty">Nessun pagamento registrato.</Typography> : payments.map((p) => (
        <Box key={p.id} data-testid={`payment-row-${p.id}`} sx={{ display: "flex", alignItems: "center", gap: 2, py: 1.4, borderBottom: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap" }}>
          <Box sx={{ flex: 1, minWidth: 160 }}><Typography sx={{ fontSize: 14, fontWeight: 600, color: "#fff" }}>{p.plan_name}</Typography><Typography sx={{ fontSize: 12.5, color: "#777" }}>{fmtDate(p.created_at)} · {p.provider === "stripe" ? "Carta (Stripe)" : p.provider === "crypto" ? "Crypto" : "PayPal"} · Rif. {p.id.slice(0, 8)}</Typography></Box>
          <Typography sx={{ fontSize: 14, color: "#fff", fontWeight: 600 }}>{(p.amount_cents / 100).toLocaleString("it-IT", { style: "currency", currency: p.currency || "EUR" })}</Typography>
          <Typography sx={{ fontSize: 12, px: 1.2, py: 0.3, borderRadius: 999, fontWeight: 600, color: p.status === "paid" ? "#fff" : "#A3A3A3", bgcolor: p.status === "paid" ? "rgba(229,9,20,0.85)" : "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)" }}>{STATUS_IT[p.status] || p.status}</Typography>
        </Box>
      ))}
      </Box>
      </div>
    </Box>
  );
}


function DevicesSection() {
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = () => fetch(`${API_URL}/api/auth/devices`, { headers: { ...authHeaders(), ...deviceHeaders() } })
    .then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!info) return null;
  if (info.exempt) return (
    <Box data-testid="account-devices-exempt">
      <Typography className="acc-subhead">Dispositivi collegati</Typography>
      <Typography sx={{ color: "#A3A3A3", fontSize: 14 }}>Account amministratore: nessun limite di dispositivi e nessuna pubblicità.</Typography>
    </Box>
  );
  const remove = async (device) => {
    const res = await fetch(`${API_URL}/api/auth/devices/${device.id}`, { method: "DELETE", headers: authHeaders() });
    setMsg(res.ok ? ["success", `${device.name} disconnesso: lo slot è libero.`] : ["error", "Rimozione non riuscita"]);
    load();
  };
  const limitText = info.limit == null ? "Dispositivi illimitati" : `${info.devices.length} di ${info.limit} ${info.limit === 1 ? "dispositivo" : "dispositivi"} (piano ${info.plan_label})`;
  return (
    <Box data-testid="account-devices">
      <Typography className="acc-subhead">Dispositivi collegati</Typography>
      <Notice kind={msg?.[0]} text={msg?.[1]} />
      <Typography sx={{ color: "#A3A3A3", fontSize: 13, mb: 1.5 }}>{limitText}. Se cambi telefono, disconnetti qui il vecchio dispositivo.</Typography>
      {info.devices.length === 0 ? <Typography sx={{ color: "#666", fontSize: 14 }}>Nessun dispositivo registrato: si registra al prossimo accesso.</Typography> : info.devices.map((d) => (
        <Box key={d.id} data-testid={`device-row-${d.id}`} sx={{ display: "flex", alignItems: "center", gap: 2, py: 1.4, borderBottom: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap" }}>
          <DevicesOtherRoundedIcon sx={{ color: d.current ? "#ff5a63" : "rgba(255,255,255,0.6)", fontSize: 22 }} />
          <Box sx={{ flex: 1, minWidth: 160 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600, color: "#fff" }}>{d.name}{d.current ? " · questo dispositivo" : ""}</Typography>
            <Typography sx={{ fontSize: 12.5, color: "#777" }}>Ultimo accesso {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}</Typography>
          </Box>
          <Box component="button" type="button" onClick={() => remove(d)} data-testid={`device-remove-${d.id}`}
            sx={{ height: 38, px: 2, borderRadius: "10px", cursor: "pointer", color: "#ff8a90", bgcolor: "rgba(229,9,20,0.1)", border: "1px solid rgba(229,9,20,0.35)", fontFamily: "var(--flixit-font)", fontWeight: 700, fontSize: 12.5 }}>
            Disconnetti
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export function Component() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const openAuthModal = useAuthModal((s) => s.openModal);
  const { user, refresh } = useCurrentUser();
  const { items: watchItems } = useContinueWatching();
  const [list, setList] = useState([]);
  const [section, setSection] = useState(params.get("ticket") || params.get("section") === "support" ? "support" : params.get("section") || "profile");

  // Anche arrivando dal footer («Contatti / Assistenza») restando su /account.
  useEffect(() => {
    if (params.get("ticket") || params.get("section") === "support") setSection("support");
    else if (params.get("section")) setSection(params.get("section"));
  }, [params]);
  useEffect(() => {
    if (!user?.id) return;
    fetchMyList().then((items) => setList(items.map((x) => ({ ...x, media_id: x.tmdbId, media_type: x.type })))).catch(() => {});
  }, [user?.id]);

  if (user === undefined) return <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center" }}><CircularProgress sx={{ color: "#E50914" }} /></Box>;
  if (!user) return (
    <Box data-testid="account-login-prompt" sx={{ minHeight: "100vh", display: "grid", placeItems: "center", px: 2, bgcolor: "#09090c" }}>
      <Box className="acc-card" sx={{ width: "100%", maxWidth: 480, textAlign: "left", borderTop: "4px solid #E50914" }}>
        <Typography sx={{ fontFamily: "var(--flixit-font)", fontWeight: 700, fontSize: 24, color: "#fff" }}>Accedi al tuo account</Typography>
        <Typography sx={{ color: "#A3A3A3", fontSize: 14, mt: 1, mb: 3 }}>Per gestire profilo, lista e abbonamento devi essere loggato.</Typography>
        <Box component="button" type="button" onClick={() => openAuthModal("login")} data-testid="account-login-button" sx={btnSx}>Accedi</Box>
      </Box>
    </Box>
  );

  const logout = async () => { await logoutEverywhere(API_URL); window.location.href = "/"; };
  // Prima portava a /admin, che rimanda alla home: il pannello non si apriva da qui.
  const goAdmin = () => openAdminPanel();
  const openItem = (it) => navigate(`/${MAIN_PATH.browse}/${it.media_type}/${it.media_id}`);
  const resume = (it) => navigate(`/${MAIN_PATH.watch}/${it.media_type}/${it.tmdb_id}${it.season ? `?season=${it.season}&episode=${it.episode}` : ""}`);

  const planBadge = user.role === "superadmin" ? ["Superadmin", "acc-badge--admin"]
    : user.role === "admin" ? ["Admin", "acc-badge--admin"]
    : user.is_premium ? ["Premium", "acc-badge--premium"] : ["Gratuito", ""];

  return (
    <main data-testid="account-page" className="acc">
      <div className="acc__glow" aria-hidden="true" />

      <header className="acc-hero" data-testid="account-header">
        <img className="acc-hero__avatar" src={avatarSrc(user.profileImage)} alt="" data-testid="account-avatar" />
        <div className="acc-hero__who">
          <span className="acc-hero__eyebrow">Il tuo account</span>
          <h1 className="acc-hero__name" data-testid="account-name">{user.name || "Profilo"}</h1>
          <span className="acc-hero__email" data-testid="account-email">{user.email}</span>
          <div className="acc-hero__badges">
            <span className={`acc-badge ${planBadge[1]}`} data-testid="account-premium-badge">{planBadge[0]}</span>
            <span className="acc-badge" data-testid="account-plan-label">{premiumLabel(user)}</span>
          </div>
          {user.is_premium || user.is_admin ? (
            <button type="button" className="acc-btn acc-btn--white acc-hero__cta" data-testid="account-hero-subscription" onClick={() => setSection("subscription")}>
              Gestisci abbonamento
            </button>
          ) : (
            <button type="button" className="acc-btn acc-hero__cta" data-testid="account-hero-premium" onClick={() => navigate("/premium")}>
              Passa a Premium
            </button>
          )}
        </div>
        <div className="acc-hero__stats">
          <button type="button" className="acc-stat" data-testid="account-stat-list" onClick={() => setSection("list")}>
            <span className="acc-stat__value">{list.length}</span>
            <span className="acc-stat__label">Nella mia lista</span>
          </button>
          <button type="button" className="acc-stat" data-testid="account-stat-watching" onClick={() => setSection("watching")}>
            <span className="acc-stat__value">{(watchItems || []).length}</span>
            <span className="acc-stat__label">Da continuare</span>
          </button>
          <button type="button" className="acc-stat acc-stat--plan" data-testid="account-stat-plan" onClick={() => setSection("subscription")}>
            <span className="acc-stat__value">{user.is_premium || user.is_admin ? "Premium" : "Free"}</span>
            <span className="acc-stat__label">Il tuo piano</span>
          </button>
        </div>
      </header>

      {needsProfileSetup(user) ? (
        <div className="acc-setup-banner" data-testid="account-setup-banner">
          <div className="acc-setup-banner__text">
            <strong>Completa il tuo profilo</strong>
            <span>Scegli nome e icona: ci vogliono pochi secondi.</span>
          </div>
          <button type="button" className="acc-btn" data-testid="account-setup-cta" onClick={() => navigate("/benvenuto?next=/account")}>
            Crea il profilo
          </button>
        </div>
      ) : null}

      <div>
        <nav className="acc-nav" data-testid="account-sidebar" aria-label="Sezioni account">
          {NAV.map(({ id, label, hint, Icon }) => (
            <button key={id} type="button" onClick={() => setSection(id)} data-testid={`account-nav-${id}`} title={hint}
              aria-current={section === id ? "page" : undefined}
              className={"acc-nav__item" + (section === id ? " is-active" : "")}>
              <span className="acc-nav__icon"><Icon sx={{ fontSize: 20 }} /></span>
              <span className="acc-nav__text">
                <span className="acc-nav__label">{label}</span>
                <span className="acc-nav__hint">{hint}</span>
              </span>
              <ChevronRightIcon className="acc-nav__chev" sx={{ fontSize: 18 }} />
            </button>
          ))}
          {user.is_admin ? (
            <button type="button" onClick={goAdmin} data-testid="account-nav-admin" className="acc-nav__item acc-nav__item--admin">
              <span className="acc-nav__icon"><AdminPanelSettingsOutlinedIcon sx={{ fontSize: 20 }} /></span>
              <span className="acc-nav__text">
                <span className="acc-nav__label">Pannello admin</span>
                <span className="acc-nav__hint">Gestione piattaforma</span>
              </span>
            </button>
          ) : null}
          <div className="acc-nav__sep" aria-hidden="true" />
          <button type="button" onClick={logout} data-testid="account-logout" className="acc-nav__item acc-nav__item--logout">
            <span className="acc-nav__icon"><LogoutIcon sx={{ fontSize: 19 }} /></span>
            <span className="acc-nav__text"><span className="acc-nav__label">Esci</span></span>
          </button>
          <RouterLink to="/privacy" data-testid="account-privacy" className="acc-nav__privacy">
            Privacy e cookie
          </RouterLink>
        </nav>

        <div className="acc-main">
          {section === "profile" && <ProfileSection user={user} onSaved={refresh} />}
          {section === "list" && <Box className="acc-card" data-testid="account-section-list"><SectionTitle sub={`${list.length} titoli salvati`}>La mia lista</SectionTitle><PosterGrid items={list} empty="Non hai ancora salvato nessun titolo." onOpen={openItem} /></Box>}
          {section === "watching" && <Box className="acc-card" data-testid="account-section-watching"><SectionTitle sub="Riprendi la visione da dove l'avevi lasciata.">Continua a guardare</SectionTitle><PosterGrid progress items={(watchItems || []).map((w) => ({ ...w, media_id: w.tmdb_id }))} empty="Nessuna visione in corso." onOpen={resume} /></Box>}
          {section === "settings" && <div className="acc-two-col"><SettingsSection user={user} onSaved={refresh} /><VideoQualitySection /></div>}
          {section === "security" && <Box className="acc-card" data-testid="account-section-security"><SectionTitle sub="Proteggi l'accesso al tuo account.">Sicurezza</SectionTitle><SecurityPanel /></Box>}
          {section === "notifications" && <NotificationsSection />}
          {section === "subscription" && <SubscriptionSection user={user} />}
          {section === "support" && <Box className="acc-card" data-testid="account-section-support"><SectionTitle sub="Apri un ticket o segui le risposte dell'assistenza.">Assistenza</SectionTitle><TicketsPanel token={userToken()} /></Box>}
        </div>
      </div>
    </main>
  );
}

export default Component;
