// @ts-nocheck
/**
 * Pannello admin di doveguardarlo — guscio unico per computer e telefono.
 * Computer: barra laterale. Telefono: barra in alto + barra delle schede in basso
 * con «Altro» che apre tutte le sezioni.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation, useParams, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { adminSessionBase, clearAdminSession } from 'src/utils/adminSession';
import useMediaQuery from '@mui/material/useMediaQuery';
import { Wordmark } from 'src/components/Logo';

import SpaceDashboardRoundedIcon from '@mui/icons-material/SpaceDashboardRounded';
import ViewCarouselRoundedIcon from '@mui/icons-material/ViewCarouselRounded';
import ViewAgendaRoundedIcon from '@mui/icons-material/ViewAgendaRounded';
import MenuOpenRoundedIcon from '@mui/icons-material/MenuOpenRounded';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import PeopleAltRoundedIcon from '@mui/icons-material/PeopleAltRounded';
import SupportAgentRoundedIcon from '@mui/icons-material/SupportAgentRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import WorkspacePremiumRoundedIcon from '@mui/icons-material/WorkspacePremiumRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import BadgeRoundedIcon from '@mui/icons-material/BadgeRounded';
import SmartDisplayRoundedIcon from '@mui/icons-material/SmartDisplayRounded';
import ShieldRoundedIcon from '@mui/icons-material/ShieldRounded';
import PlaylistAddRoundedIcon from '@mui/icons-material/PlaylistAddRounded';
import { api } from '../pages/shared';
import { resolveFullAdmin } from '../access';
import SecurityPage from '../pages/SecurityPage';
import './admin-v2.css';
import './admin-design.css';

export const ADMIN_SECTIONS = [
  {
    label: 'Sito',
    items: [
      { text: 'Panoramica', short: 'Home', icon: SpaceDashboardRoundedIcon, path: '', hint: 'Stato del sito e azioni rapide' },
      { text: 'Hero', short: 'Hero', icon: ViewCarouselRoundedIcon, path: 'hero', hint: 'Il titolo in evidenza in home', perm: 'home_view' },
      { text: 'Sezioni home', short: 'Sezioni', icon: ViewAgendaRoundedIcon, path: 'sections', hint: 'Le file di titoli della home', perm: 'home_view' },
      { text: 'Menu del sito', short: 'Menu', icon: MenuOpenRoundedIcon, path: 'menu', hint: 'Le voci in alto e in basso', perm: 'home_view' },
      { text: 'Pagine speciali', short: 'Pagine', icon: AutoAwesomeRoundedIcon, path: 'premium-pages', hint: 'Prime Visioni, Cinema d\'Autore…', perm: 'plans_view' },
    ],
  },
  {
    label: 'Persone',
    items: [
      { text: 'Utenti', short: 'Utenti', icon: PeopleAltRoundedIcon, path: 'users', hint: 'Account, inviti e accessi', perm: 'users_view' },
      { text: 'Team', short: 'Team', icon: BadgeRoundedIcon, path: 'team', hint: 'Amministratori, ruoli e permessi', perm: 'full_admin' },
      { text: 'Assistenza', short: 'Ticket', icon: SupportAgentRoundedIcon, path: 'tickets', hint: 'Richieste e messaggi degli utenti', perm: 'tickets_view' },
      { text: 'Richieste titoli', short: 'Richieste', icon: PlaylistAddRoundedIcon, path: 'richieste-titoli', hint: 'Film e serie chiesti dagli utenti', perm: 'title_requests_view', badge: 'titleRequestsPending' },
      { text: 'Telegram', short: 'Telegram', icon: SendRoundedIcon, path: 'telegram', hint: 'Canale automatico delle novità', perm: 'telegram_view' },
    ],
  },
  {
    label: 'Altro',
    items: [
      { text: 'Premium', short: 'Premium', icon: WorkspacePremiumRoundedIcon, path: 'plans', hint: 'Piani (la pagina pubblica è ancora chiusa)', perm: 'plans_view' },
      { text: 'Video Guarda', short: 'Video', icon: SmartDisplayRoundedIcon, path: 'video-guarda', hint: 'Video YouTube collegati al pulsante «Guarda»', perm: 'catalog_view' },
      { text: 'Studio', short: 'Studio', icon: SmartDisplayRoundedIcon, path: 'studio', hint: 'Caricamento dei video autorizzati', perm: 'catalog_view' },
      { text: 'Registro attività', short: 'Registro', icon: HistoryRoundedIcon, path: 'logs', hint: 'Chi ha cambiato cosa', perm: 'logs_view' },
      { text: 'Sicurezza', short: 'Sicurezza', icon: ShieldRoundedIcon, path: 'security', hint: 'Verifica in due passaggi, accessi e registro', perm: 'security_view' },
    ],
  },
];

const ALL = ADMIN_SECTIONS.flatMap((group) => group.items);
const TAB_CANDIDATES = ['', 'hero', 'users', 'tickets', 'telegram', 'security'];

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { adminSession } = useParams();
  const { email, logout, user } = useAuth();
  const isPhone = useMediaQuery('(max-width:1023px)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const basePath = adminSessionBase(adminSession);
  // Superadmin e amministratore completo vedono tutto; gli altri ruoli
  // (editor/redazione inclusi) solo le sezioni dei loro permessi. Finché i
  // permessi non arrivano, le sezioni riservate restano nascoste: niente
  // Utenti/Team che compaiono e spariscono. Con il backend precedente, che
  // non dichiara is_full_admin, resolveFullAdmin ricava l'accesso completo
  // da ruolo/ruolo amministrativo/permessi legacy.
  const [access, setAccess] = useState({ role: user?.role || null, permissions: null, isFullAdmin: false, mfaMissing: false });
  useEffect(() => {
    const refresh = () => {
      api('/api/admin/permissions/me')
        .then((d) => setAccess((a) => ({
          ...a,
          role: d.role || user?.role || a.role,
          permissions: d.permissions || {},
          isFullAdmin: resolveFullAdmin(d, user?.role || a.role),
        })))
        .catch(() => setAccess((a) => ({
          ...a,
          role: user?.role || a.role,
          permissions: {},
          isFullAdmin: resolveFullAdmin(null, user?.role || a.role),
        })));
      api('/api/auth/security').then((d) => setAccess((a) => ({ ...a, mfaMissing: Boolean(d.required && !d.mfa_enabled) }))).catch(() => {});
    };
    refresh();
    window.addEventListener('flixit-auth-changed', refresh);
    return () => window.removeEventListener('flixit-auth-changed', refresh);
  }, [user?.role]);
  // Badge «Richieste titoli»: quante sono in attesa (pending). Si aggiorna
  // all'apertura, ogni minuto e subito dopo una modifica nella sezione.
  const [titleRequestsPending, setTitleRequestsPending] = useState(0);
  const canTitleRequests = Boolean(access.permissions?.title_requests_view);
  useEffect(() => {
    if (!canTitleRequests) { setTitleRequestsPending(0); return undefined; }
    let cancelled = false;
    const refresh = () => {
      api('/api/admin/title-requests?status=pending')
        .then((d) => { if (!cancelled) setTitleRequestsPending(Number(d?.counts?.pending ?? d?.items?.length ?? 0) || 0); })
        .catch(() => {});
    };
    refresh();
    const id = window.setInterval(refresh, 60000);
    window.addEventListener('flixit-title-requests-changed', refresh);
    return () => { cancelled = true; window.clearInterval(id); window.removeEventListener('flixit-title-requests-changed', refresh); };
  }, [canTitleRequests]);
  const badgeValue = (item) => (item.badge === 'titleRequestsPending' ? titleRequestsPending : 0);
  const allowed = (item) => {
    if (!item?.perm) return true;
    if (!access.permissions) return false;
    if (item.perm === 'full_admin') return access.isFullAdmin;
    return Boolean(access.permissions[item.perm]);
  };
  const sections = ADMIN_SECTIONS.map((group) => ({ ...group, items: group.items.filter(allowed) })).filter((group) => group.items.length);
  const TABS = TAB_CANDIDATES.filter((path) => allowed(ALL.find((item) => item.path === path))).slice(0, 4);

  const routeFor = (path: string) => (path ? `${basePath}/${path}` : basePath);
  const isActive = (path: string) => {
    const target = routeFor(path);
    return path ? location.pathname === target || location.pathname.startsWith(`${target}/`) : location.pathname === target || location.pathname === `${target}/`;
  };
  const current = useMemo(() => ALL.find((item) => item.path && isActive(item.path)) || ALL[0], [location.pathname, basePath]);

  useEffect(() => setSheetOpen(false), [location.pathname]);
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setSheetOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);
  // html.ax-html (token, sfondo, portali) lo gestisce AdminTheme in
  // lazyRoutes: vale anche prima che questa shell si monti (login/caricamento)
  // e non si spegne se la shell si smonta restando nell'area admin.

  const go = (path: string) => {
    navigate(routeFor(path));
    window.scrollTo({ top: 0 });
  };
  const handleLogout = () => {
    logout();
    clearAdminSession();
    navigate('/', { replace: true });
  };

  const navList = (
    <nav className="ax-nav" aria-label="Sezioni admin">
      {sections.map((group) => (
        <div className="ax-nav__group" key={group.label}>
          <p className="ax-nav__label">{group.label}</p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.path);
            return (
              <button
                type="button"
                key={item.text}
                className={'ax-nav__item' + (active ? ' is-active' : '')}
                onClick={() => go(item.path)}
                aria-current={active ? 'page' : undefined}
                data-testid={`nav-${item.path || 'dashboard'}`}
              >
                <Icon />
                <span className="ax-nav__text">
                  <strong>{item.text}</strong>
                  {isPhone ? <small>{item.hint}</small> : null}
                </span>
                {badgeValue(item) > 0 ? (
                  <span className="ax-nav__badge" data-testid={`nav-badge-${item.path}`} aria-label={`${badgeValue(item)} in attesa`}>
                    {badgeValue(item) > 99 ? '99+' : badgeValue(item)}
                  </span>
                ) : null}
                {isPhone ? <ChevronRightRoundedIcon className="ax-nav__chev" /> : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="ax-foot">
      <button type="button" className="ax-foot__btn" onClick={() => navigate('/')}>
        <HomeRoundedIcon /> Torna al sito
      </button>
      <button type="button" className="ax-foot__btn is-danger" onClick={handleLogout}>
        <LogoutRoundedIcon /> Esci
      </button>
      {email ? <p className="ax-foot__who">{email}</p> : null}
    </div>
  );

  return (
    <div className={'ax' + (isPhone ? ' ax--phone' : '')}>
      {!isPhone ? (
        <aside className="ax-side">
          <div className="ax-brand">
            <div className="ax-island ax-brand__logo"><Wordmark height={24} testId="admin-logo" /></div>
            <span className="ax-badge">Admin</span>
          </div>
          {navList}
          {footer}
        </aside>
      ) : null}

      <div className="ax-body">
        <header className="ax-top">
          {isPhone ? (
            <div className="ax-island ax-top__logo"><Wordmark height={20} testId="admin-logo-phone" /></div>
          ) : null}
          <div className="ax-top__title">
            <h1>{current.text}</h1>
            <span>{current.hint}</span>
          </div>
          {isPhone ? <span className="ax-badge">Admin</span> : null}
          {!isPhone && access.role ? (
            <span className={'ax-top__role' + (access.role === 'superadmin' ? ' is-super' : '')}>
              {access.role === 'superadmin' ? 'Superadmin' : access.role}
            </span>
          ) : null}
        </header>

        <main className="ax-main">
          {access.mfaMissing ? <SecurityPage forced /> : <Outlet />}
        </main>
      </div>

      {isPhone ? (
        <>
          <nav className="ax-tabs" aria-label="Sezioni principali">
            <div className="ax-island ax-tabs__bar">
              {TABS.map((path) => {
                const item = ALL.find((entry) => entry.path === path);
                return (
                  <button type="button" key={path || 'home'} className={isActive(path) && !sheetOpen ? 'is-active' : ''} onClick={() => go(path)}>
                    {item.short}
                  </button>
                );
              })}
              <button type="button" className={sheetOpen || !TABS.some((p) => isActive(p)) ? 'is-active' : ''} onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
                Altro
                {titleRequestsPending > 0 && !isActive('richieste-titoli') ? (
                  <span className="ax-tabs__badge" data-testid="nav-badge-altro" aria-label={`${titleRequestsPending} richieste titoli in attesa`}>
                    {titleRequestsPending > 99 ? '99+' : titleRequestsPending}
                  </span>
                ) : null}
              </button>
            </div>
          </nav>

          {sheetOpen ? (
            <div className="ax-sheet" role="dialog" aria-modal="true" aria-label="Tutte le sezioni" onClick={() => setSheetOpen(false)}>
              <div className="ax-sheet__panel" onClick={(event) => event.stopPropagation()}>
                <div className="ax-sheet__head">
                  <strong>Tutte le sezioni</strong>
                  <button type="button" onClick={() => setSheetOpen(false)} aria-label="Chiudi"><CloseRoundedIcon /></button>
                </div>
                {navList}
                {footer}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

export default AdminLayout;
