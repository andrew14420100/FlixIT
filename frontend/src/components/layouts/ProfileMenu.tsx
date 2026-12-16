// @ts-nocheck
import Popover from "@mui/material/Popover";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import BookmarkBorderIcon from "@mui/icons-material/BookmarkBorder";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import LogoutOutlinedIcon from "@mui/icons-material/LogoutOutlined";
import { premiumLabel } from "src/hooks/useCurrentUser";
import { openAdminPanel } from "src/utils/adminSession";
import "./profile-menu.css";

/**
 * Voci del dropdown profilo: solo quelle importanti e reali.
 * - Premium compare una volta sola, come azione principale (mai banner +
 *   riga "Abbonamento" duplicati). Per admin/superadmin non serve: hanno
 *   Premium illimitato e il badge in testata lo dice già.
 * - Niente "Gestisci" (= Account), Continua a guardare, Le mie piattaforme,
 *   Guida o versione: hanno già il loro posto altrove (home, pillola
 *   piattaforme, menu mobile, campanella novità).
 */
export function profileMenuItems(user) {
  const isAdmin = Boolean(user?.is_admin);
  const items = [];

  if (!isAdmin) {
    items.push(
      user?.is_premium
        ? {
            id: "premium",
            testId: "profile-menu-premium-status",
            label: "Premium",
            hint: premiumLabel(user),
            Icon: WorkspacePremiumOutlinedIcon,
            to: "/account?section=subscription",
            primary: true,
          }
        : {
            id: "premium",
            testId: "menu-upgrade",
            label: "Passa a Premium",
            hint: "Piani e vantaggi",
            Icon: WorkspacePremiumOutlinedIcon,
            to: "/premium",
            primary: true,
          }
    );
  }

  items.push(
    { id: "account", label: "Account", Icon: PersonOutlineIcon, to: "/account" },
    { id: "my-list", label: "La mia lista", Icon: BookmarkBorderIcon, to: "/account?section=list" },
    { id: "settings", label: "Impostazioni", Icon: SettingsOutlinedIcon, to: "/account?section=settings" }
  );

  if (isAdmin) {
    items.push({
      id: "admin",
      label: "Pannello admin",
      Icon: AdminPanelSettingsOutlinedIcon,
      admin: true,
    });
  }

  return items;
}

/** Badge ruolo in testata: solo per chi amministra (per gli altri lo stato
 *  Premium è già la voce principale del menu, niente doppioni). */
export function profileRoleBadge(user) {
  if (user?.role === "superadmin") return "Superadmin";
  if (user?.is_admin) return "Admin";
  return null;
}

export default function ProfileMenu({ anchorEl, onClose, user, avatarImage, onNavigate, onLogout }) {
  const items = profileMenuItems(user);
  const badge = profileRoleBadge(user);

  const goAdmin = () => {
    onClose();
    openAdminPanel();
  };

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
      transitionDuration={{ enter: 0, exit: 280 }}
      TransitionProps={{ onEnter: (node) => node?.classList?.remove("lh-pop--out"), onExit: (node) => node?.classList?.add("lh-pop--out") }}
      PaperProps={{ className: "lh-pop lh-menu lh-menu--profile", "data-testid": "profile-menu", "aria-label": "Account" }}
    >
      <div className="pm-head lh-mi" data-testid="profile-menu-header">
        <span className="pm-avatar"><img src={avatarImage} alt="" /></span>
        <span className="pm-who">
          <span className="pm-name" data-testid="profile-menu-name">{user?.name || "Profilo"}</span>
          {user?.email ? (
            <span className="pm-email" data-testid="profile-menu-email">{user.email}</span>
          ) : null}
        </span>
        {badge ? <span className="pm-badge" data-testid="profile-menu-badge">{badge}</span> : null}
      </div>

      <nav className="pm-list" aria-label="Menu account">
        {items.map((item, index) => {
          const Icon = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              className={"pm-row lh-mi" + (item.primary ? " pm-row--premium" : "")}
              style={{ animationDelay: 0.04 + index * 0.04 + "s" }}
              onClick={() => (item.admin ? goAdmin() : onNavigate(item.to))}
              data-testid={item.testId || "menu-" + item.id}
            >
              <span className="pm-icon" aria-hidden="true"><Icon /></span>
              <span className="pm-text">
                <span className="pm-label">{item.label}</span>
                {item.hint ? <span className="pm-hint">{item.hint}</span> : null}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="pm-foot lh-mi" style={{ animationDelay: 0.04 + items.length * 0.04 + "s" }}>
        <button type="button" className="pm-row pm-row--logout" onClick={onLogout} data-testid="menu-logout">
          <span className="pm-icon" aria-hidden="true"><LogoutOutlinedIcon /></span>
          <span className="pm-text"><span className="pm-label">Esci</span></span>
        </button>
      </div>
    </Popover>
  );
}
