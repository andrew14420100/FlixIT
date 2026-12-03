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
import { DgGlassIcon } from 'src/components/Logo';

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
import AppsRoundedIcon from '@mui/icons-material/AppsRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import './admin-v2.css';

export const ADMIN_SECTIONS = [
  {
    label: 'Sito',
    items: [
      { text: 'Panoramica', short: 'Home', icon: SpaceDashboardRoundedIcon, path: '', hint: 'Stato del sito e azioni rapide' },
      { text: 'Hero', short: 'Hero', icon: ViewCarouselRoundedIcon, path: 'hero', hint: 'Il titolo in evidenza in home' },
      { text: 'Sezioni home', short: 'Sezioni', icon: ViewAgendaRoundedIcon, path: 'sections', hint: 'Le file di titoli della home' },
      { text: 'Menu del sito', short: 'Menu', icon: MenuOpenRoundedIcon, path: 'menu', hint: 'Le voci in alto e in basso' },
      { text: 'Pagine speciali', short: 'Pagine', icon: AutoAwesomeRoundedIcon, path: 'premium-pages', hint: 'Prime Visioni, Cinema d\'Autore…' },
    ],
  },
  {
    label: 'Persone',
    items: [
      { text: 'Utenti', short: 'Utenti', icon: PeopleAltRoundedIcon, path: 'users', hint: 'Account, permessi e sospensioni' },
      { text: 'Assistenza', short: 'Ticket', icon: SupportAgentRoundedIcon, path: 'tickets', hint: 'Richieste e messaggi degli utenti' },
      { text: 'Telegram', short: 'Telegram', icon: SendRoundedIcon, path: 'telegram', hint: 'Canale automatico delle novità' },
    ],
  },
  {
    label: 'Altro',
    items: [
      { text: 'Premium', short: 'Premium', icon: WorkspacePremiumRoundedIcon, path: 'plans', hint: 'Piani (la pagina pubblica è ancora chiusa)' },
      { text: 'Registro attività', short: 'Registro', icon: HistoryRoundedIcon, path: 'logs', hint: 'Chi ha cambiato cosa' },
    ],
  },
];

const ALL = ADMIN_SECTIONS.flatMap((group) => group.items);
const TABS = ['', 'hero', 'users', 'tickets'];

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { adminSession } = useParams();
  const { email, logout } = useAuth();
  const isPhone = useMediaQuery('(max-width:1023px)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const basePath = adminSessionBase(adminSession);

  const routeFor = (path: string) => (path ? `${basePath}/${path}` : basePath);
  const isActive = (path: string) => {
    const target = routeFor(path);
    return path ? location.pathname === target || location.pathname.startsWith(`${target}/`) : location.pathname === target || location.pathname === `${target}/`;
  };
  const current = useMemo(() => ALL.find((item) => item.path && isActive(item.path)) || ALL[0], [location.pathname, basePath]);

  useEffect(() => setSheetOpen(false), [location.pathname]);
  useEffect(() => {
    document.documentElement.classList.add('ax-html');
    return () => document.documentElement.classList.remove('ax-html');
  }, []);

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
      {ADMIN_SECTIONS.map((group) => (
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
                data-testid={`nav-${item.path || 'dashboard'}`}
              >
                <Icon />
                <span className="ax-nav__text">
                  <strong>{item.text}</strong>
                  {isPhone ? <small>{item.hint}</small> : null}
                </span>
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
            <DgGlassIcon size={40} />
            <div>
              <strong>doveguardarlo</strong>
              <span>Pannello admin</span>
            </div>
          </div>
          {navList}
          {footer}
        </aside>
      ) : null}

      <div className="ax-body">
        <header className="ax-top">
          {isPhone ? <DgGlassIcon size={34} /> : null}
          <div className="ax-top__title">
            <span>{isPhone ? 'Admin' : 'Pannello admin'}</span>
            <h1>{current.text}</h1>
          </div>
          {!isPhone ? <p className="ax-top__hint">{current.hint}</p> : null}
        </header>

        <main className="ax-main">
          <Outlet />
        </main>
      </div>

      {isPhone ? (
        <>
          <nav className="ax-tabs" aria-label="Sezioni principali">
            {TABS.map((path) => {
              const item = ALL.find((entry) => entry.path === path);
              const Icon = item.icon;
              return (
                <button type="button" key={path || 'home'} className={isActive(path) && !sheetOpen ? 'is-active' : ''} onClick={() => go(path)}>
                  <Icon />
                  <span>{item.short}</span>
                </button>
              );
            })}
            <button type="button" className={sheetOpen || !TABS.some((p) => isActive(p)) ? 'is-active' : ''} onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
              <AppsRoundedIcon />
              <span>Altro</span>
            </button>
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
