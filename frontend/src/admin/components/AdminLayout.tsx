// @ts-nocheck
/**
 * Pannello admin di doveguardarlo — shell nuova, stesso linguaggio della home.
 *
 * Non è un restyle della vecchia barra laterale: la struttura è quella del
 * sito pubblico. In alto la testata liquida (isole di vetro con sheen:
 * marchio, selettore di sezione, campanella notifiche, menu account),
 * sotto una rail di sezioni raggruppate su computer e, su telefono, la
 * barra a pillola in basso con foglio «Altro» a tutto schermo.
 * I dropdown (sezioni e account) sono Popover MUI con la stessa animazione
 * a molla del menu profilo della home, entrata e uscita.
 *
 * Permessi, rotte, badge e testid sono quelli di sempre: cambia solo la
 * presentazione. Lo stile vive in admin-home.css (unico foglio admin).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation, useParams, Outlet } from 'react-router-dom';
import Popover from '@mui/material/Popover';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useAuth } from '../context/AuthContext';
import { adminSessionBase, clearAdminSession } from 'src/utils/adminSession';
import { Wordmark } from 'src/components/Logo';
import NotificationsBell from 'src/components/layouts/NotificationsBell';
import { useNotifications } from 'src/hooks/useNotifications';

import SpaceDashboardRoundedIcon from '@mui/icons-material/SpaceDashboardRounded';
import ViewCarouselRoundedIcon from '@mui/icons-material/ViewCarouselRounded';
import PeopleAltRoundedIcon from '@mui/icons-material/PeopleAltRounded';
import SupportAgentRoundedIcon from '@mui/icons-material/SupportAgentRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import WorkspacePremiumRoundedIcon from '@mui/icons-material/WorkspacePremiumRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import BadgeRoundedIcon from '@mui/icons-material/BadgeRounded';
import SmartDisplayRoundedIcon from '@mui/icons-material/SmartDisplayRounded';
import MovieCreationRoundedIcon from '@mui/icons-material/MovieCreationRounded';
import ShieldRoundedIcon from '@mui/icons-material/ShieldRounded';
import PlaylistAddRoundedIcon from '@mui/icons-material/PlaylistAddRounded';
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import CurrencyBitcoinRoundedIcon from '@mui/icons-material/CurrencyBitcoinRounded';
import { api } from '../pages/shared';
import { resolveFullAdmin } from '../access';
import SecurityPage from '../pages/SecurityPage';
import './admin-home.css';

/**
 * Disposizione ordinata (stile visivo invariato): prima ciò che si vede in
 * home, poi contenuti, persone, soldi e infine sistema. Le vecchie voci
 * «Sezioni home», «Menù del sito» e «Pagine speciali» non gestivano nulla
 * e sono tolte dal menu (le rotte reindirizzano alla Panoramica).
 * Pagamenti e Criptovalute sono voci vere: prima la rotta payments
 * reindirizzava alla Panoramica e la card crypto era irraggiungibile.
 */
export const ADMIN_SECTIONS = [
  {
    label: 'Home',
    items: [
      { text: 'Panoramica', short: 'Home', icon: SpaceDashboardRoundedIcon, path: '', hint: 'Stato del sito e azioni rapide' },
      { text: 'Hero', short: 'Hero', icon: ViewCarouselRoundedIcon, path: 'hero', hint: 'Il titolo in evidenza in home', perm: 'home_view' },
    ],
  },
  {
    label: 'Contenuti',
    items: [
      { text: 'Studio', short: 'Studio', icon: MovieCreationRoundedIcon, path: 'studio', hint: 'Caricamento dei video autorizzati', perm: 'catalog_view' },
      { text: 'Video Guarda', short: 'Video', icon: SmartDisplayRoundedIcon, path: 'video-guarda', hint: 'Video collegati al pulsante «Guarda»', perm: 'catalog_view' },
      { text: 'Richieste titoli', short: 'Richieste', icon: PlaylistAddRoundedIcon, path: 'richieste-titoli', hint: 'Film e serie chiesti dagli utenti', perm: 'title_requests_view', badge: 'titleRequestsPending' },
    ],
  },
  {
    label: 'Persone',
    items: [
      { text: 'Utenti', short: 'Utenti', icon: PeopleAltRoundedIcon, path: 'users', hint: 'Account, inviti e accessi', perm: 'users_view' },
      { text: 'Team', short: 'Team', icon: BadgeRoundedIcon, path: 'team', hint: 'Amministratori, ruoli e permessi', perm: 'full_admin' },
      { text: 'Assistenza', short: 'Ticket', icon: SupportAgentRoundedIcon, path: 'tickets', hint: 'Richieste e messaggi degli utenti', perm: 'tickets_view' },
      { text: 'Telegram', short: 'Telegram', icon: SendRoundedIcon, path: 'telegram', hint: 'Canale automatico delle novità', perm: 'telegram_view' },
    ],
  },
  {
    label: 'Premium e pagamenti',
    items: [
      { text: 'Premium', short: 'Premium', icon: WorkspacePremiumRoundedIcon, path: 'plans', hint: 'Piani, prezzi e vantaggi', perm: 'plans_view' },
      { text: 'Pagamenti', short: 'Pagamenti', icon: PaymentsRoundedIcon, path: 'payments', hint: 'Transazioni Stripe, PayPal e Crypto', perm: 'payments_view' },
      { text: 'Criptovalute', short: 'Crypto', icon: CurrencyBitcoinRoundedIcon, path: 'crypto', hint: 'Link, rete e indirizzo per pagare in crypto', perm: 'payments_view', accent: 'crypto' },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { text: 'Registro attività', short: 'Registro', icon: HistoryRoundedIcon, path: 'logs', hint: 'Chi ha cambiato cosa', perm: 'logs_view' },
      { text: 'Sicurezza', short: 'Sicurezza', icon: ShieldRoundedIcon, path: 'security', hint: 'Verifica in due passaggi, accessi e registro', perm: 'security_view' },
    ],
  },
];

const ALL = ADMIN_SECTIONS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));
// Telefono: le quattro cose che si aprono più spesso + «Altro» con tutto il
// resto. Se un permesso manca, subentra la candidata successiva.
export const ADMIN_TAB_CANDIDATES = ['', 'hero', 'richieste-titoli', 'crypto', 'plans', 'users', 'tickets'];
const TAB_CANDIDATES = ADMIN_TAB_CANDIDATES;

/** Etichetta ruolo leggibile (il valore grezzo resta quello del backend). */
export function adminRoleLabel(role, isFullAdmin) {
  if (role === 'superadmin') return 'Superadmin';
  if (isFullAdmin) return 'Admin completo';
  if (!role) return 'Admin';
  return String(role).charAt(0).toUpperCase() + String(role).slice(1);
}

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { adminSession } = useParams();
  const { email, logout, user } = useAuth();
  const notifications = useNotifications();
  const isPhone = useMediaQuery('(max-width:1023px)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sectionsAnchor, setSectionsAnchor] = useState(null);
  const [accountAnchor, setAccountAnchor] = useState(null);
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
  const CurrentIcon = current.icon;
  const roleLabel = adminRoleLabel(access.role, access.isFullAdmin);
  const initial = String(user?.name || email || 'A').trim().charAt(0).toUpperCase() || 'A';

  useEffect(() => {
    setSheetOpen(false);
    setSectionsAnchor(null);
    setAccountAnchor(null);
  }, [location.pathname]);
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setSheetOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);
  // html.dg-admin-html (sfondo, portali MUI) lo gestisce AdminTheme in
  // lazyRoutes: vale anche prima che questa shell si monti (login/caricamento)
  // e non si spegne se la shell si smonta restando nell'area admin.

  const go = (path: string) => {
    setSectionsAnchor(null);
    setSheetOpen(false);
    navigate(routeFor(path));
    window.scrollTo({ top: 0 });
  };
  const handleLogout = () => {
    setAccountAnchor(null);
    logout();
    clearAdminSession();
    navigate('/', { replace: true });
  };

  const badge = (item, className) => (badgeValue(item) > 0 ? (
    <span className={className} data-testid={`nav-badge-${item.path}`} aria-label={`${badgeValue(item)} in attesa`}>
      {badgeValue(item) > 99 ? '99+' : badgeValue(item)}
    </span>
  ) : null);

  /* Rail (computer) e foglio «Altro» (telefono) condividono la stessa lista:
     gruppi con etichetta, voce attiva a pillola bianca come la home. */
  const navList = (variant) => (
    <nav className={`dg-admin-nav dg-admin-nav--${variant}`} aria-label="Sezioni admin">
      {sections.map((group) => (
        <section className="dg-admin-nav__group" key={group.label} aria-label={group.label}>
          <h2 className="dg-admin-nav__label"><span>{group.label}</span><em>{group.items.length}</em></h2>
          <ul className="dg-admin-nav__list">
            {group.items.map((item, index) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <li key={item.text} style={{ '--dg-i': index }}>
                  <button
                    type="button"
                    className={'dg-admin-nav__item' + (active ? ' is-active' : '') + (item.accent ? ` is-${item.accent}` : '')}
                    onClick={() => go(item.path)}
                    aria-current={active ? 'page' : undefined}
                    title={item.hint}
                    data-path={item.path || 'dashboard'}
                    data-testid={`nav-${item.path || 'dashboard'}`}
                  >
                    <span className="dg-admin-nav__icon" aria-hidden="true"><Icon /></span>
                    <span className="dg-admin-nav__text">
                      <strong>{item.text}</strong>
                      <small>{item.hint}</small>
                    </span>
                    {badge(item, 'dg-admin-count')}
                    <ChevronRightRoundedIcon className="dg-admin-nav__chev" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );

  const identity = (
    <div className="dg-admin-identity">
      <span className="dg-admin-avatar" aria-hidden="true">{initial}</span>
      <span className="dg-admin-identity__text">
        <strong>{user?.name || roleLabel}</strong>
        {email ? <small>{email}</small> : null}
      </span>
      <span className={'dg-admin-role' + (access.role === 'superadmin' ? ' is-super' : '')}>{roleLabel}</span>
    </div>
  );

  const popoverProps = (extraClass, testId, label) => ({
    anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
    transformOrigin: { vertical: 'top', horizontal: 'right' },
    transitionDuration: { enter: 0, exit: 280 },
    TransitionProps: {
      onEnter: (node) => node?.classList?.remove('dg-admin-pop--out'),
      onExit: (node) => node?.classList?.add('dg-admin-pop--out'),
    },
    PaperProps: { className: `dg-admin-pop ${extraClass}`, 'data-testid': testId, role: 'dialog', 'aria-label': label },
  });

  return (
    <div className={'dg-admin' + (isPhone ? ' dg-admin--phone' : '')} data-testid="admin-shell">
      <div className="dg-admin-ambient" aria-hidden="true"><span /><span /></div>

      {/* Testata liquida: le stesse isole di vetro della home. */}
      <header className="dg-admin-header">
        <div className="dg-admin-island dg-admin-brand">
          <Wordmark height={isPhone ? 20 : 24} testId={isPhone ? 'admin-logo-phone' : 'admin-logo'} />
          <span className="dg-admin-brand__badge">Admin</span>
        </div>

        <button
          type="button"
          className={'dg-admin-island dg-admin-switcher' + (sectionsAnchor ? ' is-open' : '')}
          onClick={(event) => setSectionsAnchor(event.currentTarget)}
          aria-haspopup="dialog"
          aria-expanded={Boolean(sectionsAnchor)}
          data-testid="admin-section-switcher"
        >
          <span className="dg-admin-switcher__icon" aria-hidden="true"><CurrentIcon /></span>
          <span className="dg-admin-switcher__text">
            <small>{current.group}</small>
            <strong>{current.text}</strong>
          </span>
          {badge(current, 'dg-admin-count')}
          <ExpandMoreRoundedIcon className="dg-admin-switcher__chev" aria-hidden="true" />
        </button>

        <div className="dg-admin-header__actions">
          <div className="dg-admin-island dg-admin-bell">
            <NotificationsBell notifications={notifications} />
          </div>
          <button
            type="button"
            className={'dg-admin-island dg-admin-account' + (accountAnchor ? ' is-open' : '')}
            onClick={(event) => setAccountAnchor(event.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={Boolean(accountAnchor)}
            aria-label={`Account admin, ${roleLabel}`}
            data-testid="admin-account-button"
          >
            <span className="dg-admin-avatar" aria-hidden="true">{initial}</span>
            {!isPhone ? (
              <span className="dg-admin-account__text">
                <strong>{user?.name || 'Admin'}</strong>
                <small>{roleLabel}</small>
              </span>
            ) : null}
            <ExpandMoreRoundedIcon className="dg-admin-account__chev" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="dg-admin-layout">
        {!isPhone ? (
          <aside className="dg-admin-rail">
            {navList('rail')}
            <div className="dg-admin-rail__foot">{identity}</div>
          </aside>
        ) : null}

        <div className="dg-admin-body">
          {/* Testata pagina in stile home: banda di vetro con glow rosso/viola
              e icona di sezione. Stile inline di proposito: resta evidente
              anche se un foglio globale vince sulle classi (vedi admin-home.css). */}
          <div
            className="dg-admin-pagehead"
            data-testid="admin-pagehead"
            style={{
              position: 'relative', overflow: 'hidden', borderRadius: 30,
              border: '1px solid rgba(255,90,99,.38)',
              background: 'radial-gradient(560px 260px at 0% 0%, rgba(229,9,20,.34), transparent 62%), radial-gradient(520px 260px at 100% 0%, rgba(168,18,127,.26), transparent 60%), linear-gradient(160deg, rgba(255,255,255,.09), rgba(255,255,255,.02) 55%), rgba(18,18,24,.92)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,.22), 0 30px 70px rgba(0,0,0,.55), 0 14px 44px rgba(229,9,20,.30)',
              padding: isPhone ? '20px 18px' : '26px 30px',
              marginBottom: 20,
            }}
          >
            <span aria-hidden="true" style={{ position: 'absolute', inset: '0 auto 0 0', width: 5, background: 'linear-gradient(180deg,#ff3d4f,#e50914 55%,#a8127f)', boxShadow: '0 0 24px rgba(229,9,20,.8)' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span aria-hidden="true" style={{ flex: 'none', width: isPhone ? 52 : 64, height: isPhone ? 52 : 64, borderRadius: 20, display: 'grid', placeItems: 'center', color: '#fff', background: 'linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)', boxShadow: '0 14px 38px rgba(229,9,20,.5), inset 0 1px 0 rgba(255,255,255,.4)' }}>
                <CurrentIcon style={{ fontSize: isPhone ? 28 : 34 }} />
              </span>
              <div style={{ minWidth: 0 }}>
                <p className="dg-admin-pagehead__eyebrow">{current.group} · Pannello admin</p>
                <h1>{current.text}</h1>
                <p className="dg-admin-pagehead__hint">{current.hint}</p>
              </div>
            </div>
          </div>
          <main className="dg-admin-main" key={location.pathname}>
            {access.mfaMissing ? <SecurityPage forced /> : <Outlet />}
          </main>
        </div>
      </div>

      {/* Dropdown sezioni: tutte quelle permesse, raggruppate, attiva segnata. */}
      <Popover
        open={Boolean(sectionsAnchor)}
        anchorEl={sectionsAnchor}
        onClose={() => setSectionsAnchor(null)}
        {...popoverProps('dg-admin-pop--sections', 'admin-sections-menu', 'Tutte le sezioni admin')}
      >
        <div className="dg-admin-menu__head">
          <strong>Sezioni</strong>
          <span>{sections.reduce((total, group) => total + group.items.length, 0)} disponibili</span>
        </div>
        <div className="dg-admin-menu__scroll">
          {sections.map((group) => (
            <section className="dg-admin-menu__group" key={group.label} aria-label={group.label}>
              <h2>{group.label}</h2>
              {group.items.map((item, index) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <button
                    type="button"
                    key={item.text}
                    className={'dg-admin-menu__row' + (active ? ' is-active' : '') + (item.accent ? ` is-${item.accent}` : '')}
                    data-path={item.path || 'dashboard'}
                    style={{ animationDelay: `${0.03 + index * 0.03}s` }}
                    onClick={() => go(item.path)}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`nav-menu-${item.path || 'dashboard'}`}
                  >
                    <span className="dg-admin-menu__icon" aria-hidden="true"><Icon /></span>
                    <span className="dg-admin-menu__text">
                      <strong>{item.text}</strong>
                      <small>{item.hint}</small>
                    </span>
                    {badge(item, 'dg-admin-count')}
                    {active ? <CheckRoundedIcon className="dg-admin-menu__check" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      </Popover>

      {/* Dropdown account: identità, poi le due sole azioni (sito / esci). */}
      <Popover
        open={Boolean(accountAnchor)}
        anchorEl={accountAnchor}
        onClose={() => setAccountAnchor(null)}
        {...popoverProps('dg-admin-pop--account', 'admin-account-menu', 'Account admin')}
      >
        <div className="dg-admin-menu__identity">{identity}</div>
        <nav className="dg-admin-menu__actions" aria-label="Azioni account">
          <button
            type="button"
            className="dg-admin-menu__row"
            style={{ animationDelay: '0.04s' }}
            onClick={() => { setAccountAnchor(null); navigate('/'); }}
            data-testid="admin-back-to-site"
          >
            <span className="dg-admin-menu__icon" aria-hidden="true"><HomeRoundedIcon /></span>
            <span className="dg-admin-menu__text"><strong>Torna al sito</strong><small>La home di doveguardarlo</small></span>
            <ChevronRightRoundedIcon className="dg-admin-menu__chev" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="dg-admin-menu__row is-danger"
            style={{ animationDelay: '0.08s' }}
            onClick={handleLogout}
            data-testid="admin-logout"
          >
            <span className="dg-admin-menu__icon" aria-hidden="true"><LogoutRoundedIcon /></span>
            <span className="dg-admin-menu__text"><strong>Esci</strong><small>Chiudi la sessione admin</small></span>
          </button>
        </nav>
      </Popover>

      {isPhone ? (
        <>
          <nav className="dg-admin-tabs" aria-label="Sezioni principali">
            <div className="dg-admin-island dg-admin-tabs__bar">
              {TABS.map((path) => {
                const item = ALL.find((entry) => entry.path === path);
                const Icon = item.icon;
                const active = isActive(path) && !sheetOpen;
                return (
                  <button type="button" key={path || 'home'} className={active ? 'is-active' : ''} onClick={() => go(path)} aria-current={active ? 'page' : undefined} data-testid={`nav-tab-${path || 'dashboard'}`}>
                    <Icon aria-hidden="true" />
                    <span>{item.short}</span>
                    {badgeValue(item) > 0 ? (
                      <span className="dg-admin-tabs__badge" data-testid={`nav-badge-tab-${path}`} aria-label={`${badgeValue(item)} in attesa`}>
                        {badgeValue(item) > 99 ? '99+' : badgeValue(item)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              <button
                type="button"
                className={sheetOpen || !TABS.some((p) => isActive(p)) ? 'is-active' : ''}
                onClick={() => setSheetOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
              >
                <GridViewRoundedIcon aria-hidden="true" />
                <span>Altro</span>
                {titleRequestsPending > 0 && !TABS.includes('richieste-titoli') && !isActive('richieste-titoli') ? (
                  <span className="dg-admin-tabs__badge" data-testid="nav-badge-altro" aria-label={`${titleRequestsPending} richieste titoli in attesa`}>
                    {titleRequestsPending > 99 ? '99+' : titleRequestsPending}
                  </span>
                ) : null}
              </button>
            </div>
          </nav>

          {sheetOpen ? (
            <div className="dg-admin-sheet" role="dialog" aria-modal="true" aria-label="Tutte le sezioni" onClick={() => setSheetOpen(false)}>
              <div className="dg-admin-sheet__panel" onClick={(event) => event.stopPropagation()}>
                <div className="dg-admin-sheet__handle" aria-hidden="true" />
                <div className="dg-admin-sheet__head">
                  <div>
                    <strong>Tutte le sezioni</strong>
                    <small>{roleLabel}{email ? ` · ${email}` : ''}</small>
                  </div>
                  <button type="button" onClick={() => setSheetOpen(false)} aria-label="Chiudi"><CloseRoundedIcon /></button>
                </div>
                {navList('sheet')}
                <div className="dg-admin-sheet__foot">
                  <button type="button" onClick={() => navigate('/')}><HomeRoundedIcon /> Torna al sito</button>
                  <button type="button" className="is-danger" onClick={handleLogout}><LogoutRoundedIcon /> Esci</button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

export default AdminLayout;
