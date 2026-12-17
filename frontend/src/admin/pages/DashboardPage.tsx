// @ts-nocheck
/** Panoramica admin: i numeri che contano e le azioni più usate, comoda anche da telefono. */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CircularProgress from '@mui/material/CircularProgress';
import PeopleAltRoundedIcon from '@mui/icons-material/PeopleAltRounded';
import SupportAgentRoundedIcon from '@mui/icons-material/SupportAgentRounded';
import WorkspacePremiumRoundedIcon from '@mui/icons-material/WorkspacePremiumRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import ViewCarouselRoundedIcon from '@mui/icons-material/ViewCarouselRounded';
import PlaylistAddRoundedIcon from '@mui/icons-material/PlaylistAddRounded';
import CurrencyBitcoinRoundedIcon from '@mui/icons-material/CurrencyBitcoinRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { adminSessionBase } from 'src/utils/adminSession';
import { adminAPI } from '../services/api';
import { APP_VERSION } from 'src/config/release';
import VisitsPanel from './VisitsPanel';

async function overview() {
  const token = adminAPI.getToken();
  const res = await fetch('/api/admin/overview', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || 'Panoramica non disponibile');
  return data;
}

const ACTION_LABEL = (log) => {
  const action = String(log?.action || '').replace(/_/g, ' ');
  return action.charAt(0).toUpperCase() + action.slice(1);
};

export default function DashboardPage() {
  const navigate = useNavigate();
  const { adminSession } = useParams();
  const base = adminSessionBase(adminSession);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    overview().then(setData).catch((err) => setError(err.message));
  }, []);

  const go = (path) => navigate(`${base}/${path}`);

  if (error) return <div className="dg-dash-empty">{error}</div>;
  if (!data) return <div className="dg-dash-empty"><CircularProgress sx={{ color: '#e50914' }} /></div>;

  const hero = data.hero || {};
  const tg = data.telegram || {};

  return (
    <div className="dg-dash" data-testid="dashboard-page">
      <section className="dg-dash-stats">
        <button type="button" className="dg-dash-stat" onClick={() => go('users')}>
          <PeopleAltRoundedIcon />
          <strong>{data.users}</strong>
          <span>Utenti registrati</span>
          <em>{data.users_week ? `+${data.users_week} questa settimana` : 'nessun nuovo utente questa settimana'}</em>
        </button>
        <button type="button" className={'dg-dash-stat' + (data.tickets_open ? ' is-alert' : '')} onClick={() => go('tickets')}>
          <SupportAgentRoundedIcon />
          <strong>{data.tickets_open}</strong>
          <span>Richieste aperte</span>
          <em>{data.tickets_open ? 'da leggere in Assistenza' : 'tutto risposto'}</em>
        </button>
        <button type="button" className="dg-dash-stat" onClick={() => go('plans')}>
          <WorkspacePremiumRoundedIcon />
          <strong>{data.premium_users}</strong>
          <span>Utenti Premium</span>
          <em>piani e vantaggi Premium</em>
        </button>
        <button type="button" className={'dg-dash-stat' + (tg.enabled ? '' : ' is-muted')} onClick={() => go('telegram')}>
          <SendRoundedIcon />
          <strong>{tg.posted}</strong>
          <span>Post su Telegram</span>
          <em>{tg.enabled ? `attivo su ${tg.channel}` : tg.token_set ? 'da attivare' : 'da collegare'}</em>
        </button>
      </section>

      <VisitsPanel />

      <section className="dg-dash-hero" onClick={() => go('hero')} role="button" tabIndex={0}>
        {hero.backdrop_path ? <img src={`https://image.tmdb.org/t/p/w780${hero.backdrop_path}`} alt="" /> : null}
        <div className="dg-dash-hero__shade" />
        <div className="dg-dash-hero__body">
          <span>In evidenza ora nella home</span>
          <strong>{hero.title || 'Nessun titolo scelto'}</strong>
          <em>Tocca per cambiarlo: nella pagina Hero trovi i titoli consigliati di oggi.</em>
        </div>
      </section>

      <section className="dg-dash-grid">
        <div className="dg-dash-card">
          <h2>Azioni rapide</h2>
          <div className="dg-dash-actions">
            <button type="button" onClick={() => go('hero')}><ViewCarouselRoundedIcon /> Cambia la hero</button>
            <button type="button" onClick={() => go('richieste-titoli')}><PlaylistAddRoundedIcon /> Richieste titoli degli utenti</button>
            <button type="button" onClick={() => go('crypto')}><CurrencyBitcoinRoundedIcon /> Pagamenti in criptovalute</button>
            <button type="button" onClick={() => window.open('/', '_blank', 'noopener')}><OpenInNewRoundedIcon /> Apri il sito</button>
          </div>
        </div>

        <div className="dg-dash-card">
          <h2>Ultime modifiche</h2>
          {data.logs?.length ? (
            <ul className="dg-dash-logs">
              {data.logs.map((log, index) => (
                <li key={index}>
                  <span>{ACTION_LABEL(log)}</span>
                  <time>{log.timestamp ? new Date(log.timestamp).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dg-dash-muted">Ancora nessuna modifica registrata.</p>
          )}
          <button type="button" className="dg-dash-link" onClick={() => go('logs')}>Vedi tutto il registro</button>
        </div>
      </section>

      <p className="dg-dash-version">Sito alla versione {APP_VERSION}</p>
    </div>
  );
}
