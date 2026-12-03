// @ts-nocheck
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import { openMyPlatforms } from "src/components/myPlatforms/MyPlatforms";
import Popover from "@mui/material/Popover";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import BookmarkRoundedIcon from "@mui/icons-material/BookmarkRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import AdminPanelSettingsRoundedIcon from "@mui/icons-material/AdminPanelSettingsRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import { openWelcome } from "src/components/WelcomeDialog";
import { premiumLabel } from "src/hooks/useCurrentUser";
import { createAdminSessionNonce, seedAdminSession } from "src/utils/adminSession";
import { latestVisibleVersion, openReleaseNotes } from "src/config/release";

const ROWS = [
  { id: "account", label: "Il mio account", hint: "Profilo, avatar, password", Icon: PersonRoundedIcon, color: "#0a84ff", to: "/account" },
  { id: "my-list", label: "La mia lista", hint: "Titoli salvati", Icon: BookmarkRoundedIcon, color: "#ff375f", to: "/account?section=list" },
  { id: "continue", label: "Continua a guardare", hint: "Riprendi da dove eri", Icon: PlayArrowRoundedIcon, color: "#ff9f0a", to: "/account?section=watching" },
  { id: "subscription", label: "Abbonamento", hint: "Stato Premium e pagamenti", Icon: WorkspacePremiumRoundedIcon, color: "#c9932e", to: "/account?section=subscription" },
  { id: "platforms", label: "Le mie piattaforme", hint: "Abbonamenti e avvisi su Telegram", Icon: TuneRoundedIcon, color: "#30d158", platforms: true },
  { id: "guide", label: "Guida al sito", hint: "Funzioni, pagine e account", Icon: MenuBookRoundedIcon, color: "#e5193f", guide: true },
];

function Row({ id, label, hint, Icon, color, onClick }) {
  return (
    <button type="button" className="lh-acc__row" onClick={onClick} data-testid={"menu-" + id}>
      <span className="lh-acc__tile" style={{ background: color }}><Icon /></span>
      <span className="lh-acc__text">
        <span className="lh-acc__label">{label}</span>
        {hint ? <span className="lh-acc__hint">{hint}</span> : null}
      </span>
      <ChevronRightRoundedIcon className="lh-acc__chev" />
    </button>
  );
}

export default function ProfileMenu({ anchorEl, onClose, user, avatarImage, onNavigate, onLogout }) {
  const isPremium = Boolean(user?.is_premium);
  const canUpgrade = !isPremium && user?.role !== "superadmin";
  const version = latestVisibleVersion();

  const goAdmin = () => {
    onClose();

    const userToken = localStorage.getItem("user_token");
    if (userToken) localStorage.setItem("admin_token", userToken);

    const nonce = createAdminSessionNonce();
    const target = window.location.origin + "/admin/" + nonce;

    // Nessuna feature da popup: i browser lo trattano come una normale nuova scheda.
    // Il nonce viene scritto esclusivamente nel sessionStorage della nuova tab.
    const adminTab = window.open("about:blank", "_blank");
    if (!adminTab) return;

    try {
      seedAdminSession(adminTab.sessionStorage, nonce);
      adminTab.opener = null;
      adminTab.location.replace(target);
      adminTab.focus?.();
    } catch {
      try { adminTab.close(); } catch {}
    }
  };

  const rows = user?.is_admin
    ? ROWS.concat([{ id: "admin", label: "Pannello admin", hint: user.role === "superadmin" ? "Superadmin" : "Amministratore", Icon: AdminPanelSettingsRoundedIcon, color: "#8e5cf7", admin: true }])
    : ROWS;

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
      transitionDuration={{ enter: 0, exit: 280 }}
      TransitionProps={{ onEnter: (node) => node?.classList?.remove("lh-pop--out"), onExit: (node) => node?.classList?.add("lh-pop--out") }}
      PaperProps={{ className: "lh-pop lh-menu", "data-testid": "profile-menu", "aria-label": "Account" }}
    >
      <div className="lh-acc__head lh-mi" data-testid="profile-menu-header">
        <span className="lh-acc__avatar"><img src={avatarImage} alt="" /></span>
        <span className="lh-acc__who">
          <span className="lh-acc__name" data-testid="profile-menu-name">{user?.name || "Profilo"}</span>
          <span className="lh-acc__email" data-testid="profile-menu-email">{user?.email || ""}</span>
        </span>
        <button type="button" className="lh-acc__manage" onClick={() => onNavigate("/account")} data-testid="menu-manage">Gestisci</button>
      </div>

      {canUpgrade ? (
        <button type="button" className="lh-acc__premium lh-mi" style={{ animationDelay: ".06s" }} onClick={() => onNavigate("/premium")} data-testid="menu-upgrade">
          <span className="lh-acc__crown"><WorkspacePremiumRoundedIcon /></span>
          <span className="lh-acc__text">
            <span className="lh-acc__ptitle">Passa a Premium</span>
            <span className="lh-acc__psub">Sblocca le sezioni esclusive</span>
          </span>
          <span className="lh-acc__cta">Scopri</span>
        </button>
      ) : (
        <button type="button" className="lh-acc__status lh-mi" style={{ animationDelay: ".06s" }} onClick={() => onNavigate("/account?section=subscription")} data-testid="profile-menu-premium-status">
          <WorkspacePremiumRoundedIcon />
          <span>{premiumLabel(user)}</span>
        </button>
      )}

      <div className="lh-acc__group lh-mi" style={{ animationDelay: ".12s" }}>
        {rows.map((row) => (
          <Row key={row.id} {...row} onClick={() => (row.admin ? goAdmin() : row.guide ? (onClose(), openWelcome()) : row.platforms ? (onClose(), openMyPlatforms()) : onNavigate(row.to))} />
        ))}
      </div>

      <div className="lh-acc__foot lh-mi" style={{ animationDelay: ".18s" }}>
        <button type="button" className="lh-acc__logout" onClick={onLogout} data-testid="menu-logout">
          <LogoutRoundedIcon />Esci
        </button>
        {version ? (
          <button type="button" className="lh-acc__ver" onClick={() => { onClose(); openReleaseNotes(version); }} data-testid="menu-version">
            {"doveguardarlo " + version}
          </button>
        ) : null}
      </div>
    </Popover>
  );
}
