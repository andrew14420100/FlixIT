// @ts-nocheck
/**
 * Sicurezza: la propria verifica in due passaggi (tutti gli admin), il riepilogo e il registro
 * degli eventi e le regole per gli amministratori, secondo i permessi del ruolo.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useAuth } from '../context/AuthContext';
import SecurityPanel from 'src/components/security/SecurityPanel';
import { api, cardSx, fieldSx, tableSx, fmt } from './shared';

export const EVENT_LABEL = {
  login_success: 'Accesso riuscito', login_failed: 'Accesso non riuscito', login_throttled: 'Accesso rallentato (troppi tentativi)',
  login_blocked: 'Accesso bloccato', account_locked: 'Account bloccato', sessions_revoked: 'Sessioni chiuse',
  mfa_enabled: '2FA attivata', mfa_disabled: '2FA disattivata', mfa_reset: '2FA azzerata dal superadmin', recovery_code_used: 'Codice di recupero usato',
  recovery_codes_regenerated: 'Nuovi codici di recupero', invite_created: 'Invito creato', invite_revoked: 'Invito revocato', invite_accepted: 'Invito accettato',
  access_link_created: 'Link di accesso creato', password_reset_by_link: 'Password reimpostata con link', email_changed: 'Email cambiata',
  account_deleted: 'Account eliminato', admin_role_assigned: 'Ruolo admin assegnato', admin_role_created: 'Ruolo creato', admin_role_updated: 'Ruolo modificato',
  admin_role_deleted: 'Ruolo eliminato', admin_demoted: 'Accesso admin tolto', user_banned: 'Utente sospeso', user_unbanned: 'Utente riattivato',
  user_role_changed: 'Ruolo utente cambiato', security_settings_changed: 'Regole di sicurezza cambiate',
};
const ALERT_TYPES = new Set(['login_failed', 'login_throttled', 'login_blocked', 'account_locked', 'mfa_disabled', 'mfa_reset', 'admin_demoted']);

function Figure({ label, value, tone }) {
  return (
    <Box sx={{ ...cardSx, p: 2, flex: '1 1 170px' }}>
      <Typography sx={{ color: 'grey.500', fontSize: 12.5 }}>{label}</Typography>
      <Typography sx={{ color: tone || '#fff', fontSize: 26, fontWeight: 800, lineHeight: 1.2 }}>{value ?? '—'}</Typography>
    </Box>
  );
}

const SecurityPage: React.FC<{ forced?: boolean }> = ({ forced = false }) => {
  const { user: me } = useAuth();
  const [perms, setPerms] = useState({});
  const [summary, setSummary] = useState(null);
  const [events, setEvents] = useState(null);
  const [type, setType] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const isSuper = me?.role === 'superadmin';
  const canView = Boolean(perms.security_view);
  const canManageSettings = Object.keys(perms).length > 0 && Object.values(perms).every(Boolean);

  useEffect(() => { api('/api/admin/permissions/me').then((d) => setPerms(d.permissions || {})).catch(() => {}); }, []);
  const load = useCallback(() => {
    if (!canView || forced) return;
    api('/api/admin/security/summary').then(setSummary).catch((e) => setError(e.message));
    const q = new URLSearchParams({ limit: '150', ...(type ? { type } : {}), ...(email.trim() ? { email: email.trim() } : {}) });
    api(`/api/admin/security/events?${q}`).then((d) => setEvents(d.items || [])).catch((e) => setError(e.message));
  }, [canView, forced, type, email]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const setRequire = (value) => api('/api/admin/security/settings', { method: 'PUT', body: JSON.stringify({ require_admin_2fa: value }) })
    .then(load).catch((e) => setError(e.message));

  return (
    <Box data-testid="admin-security-page" sx={{ display: 'grid', gap: 3 }}>
      {forced ? <Alert severity="warning">Per usare il pannello devi attivare la verifica in due passaggi sul tuo account.</Alert> : null}
      {error ? <Alert severity="error" onClose={() => setError('')}>{error}</Alert> : null}

      <Box sx={{ ...cardSx, p: 2.5 }}>
        <Typography sx={{ color: '#fff', fontWeight: 800, fontSize: 18, mb: 2 }}>Il tuo account</Typography>
        <SecurityPanel />
      </Box>

      {canView && !forced && summary ? (
        <>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <Figure label="Accessi non riusciti (24 ore)" value={summary.failed_logins_24h} tone={summary.failed_logins_24h > 20 ? '#fbbf24' : undefined} />
            <Figure label="Accessi non riusciti (7 giorni)" value={summary.failed_logins_7d} />
            <Figure label="Rallentamenti per troppi tentativi (7 giorni)" value={summary.throttled_7d} />
            <Figure label="Accessi al pannello (7 giorni)" value={summary.admin_logins_7d} />
          </Box>
          {summary.locked_accounts?.length ? <Alert severity="error">Account amministrativi bloccati: {summary.locked_accounts.join(', ')}. Per sbloccarli serve un link di accesso dalla pagina Utenti.</Alert> : null}
          {summary.admins_without_2fa?.length ? <Alert severity="warning">Amministratori senza verifica in due passaggi: {summary.admins_without_2fa.join(', ')}.</Alert> : null}

          <Box sx={{ ...cardSx, p: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ maxWidth: 640 }}>
              <Typography sx={{ color: '#fff', fontWeight: 700 }}>Verifica in due passaggi obbligatoria per gli amministratori</Typography>
              <Typography sx={{ color: 'grey.500', fontSize: 13.5 }}>Chi non l'ha attivata potrà solo configurarla, finché non lo fa. Consigliata: protegge il pannello anche se una password viene rubata.</Typography>
            </Box>
            <Switch disabled={!canManageSettings} checked={Boolean(summary.settings?.require_admin_2fa)} onChange={(e) => setRequire(e.target.checked)}
              inputProps={{ 'aria-label': 'Verifica in due passaggi obbligatoria per gli amministratori' }} />
          </Box>

          <Box sx={{ ...cardSx, p: 2.5 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
              <Typography sx={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>Registro di sicurezza</Typography>
              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                <TextField size="small" select label="Evento" value={type} onChange={(e) => setType(e.target.value)} sx={{ ...fieldSx, minWidth: 220 }}>
                  <MenuItem value="">Tutti</MenuItem>
                  {Object.entries(EVENT_LABEL).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                </TextField>
                <TextField size="small" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} sx={{ ...fieldSx, minWidth: 220 }} />
                <Button onClick={load} sx={{ color: '#fff', textTransform: 'none' }}>Aggiorna</Button>
              </Box>
            </Box>
            <Box sx={{ overflowX: 'auto' }}>
              <Box component="table" sx={tableSx}>
                <thead><tr><th>Quando</th><th>Evento</th><th>Account</th><th>Da</th><th>Dettagli</th></tr></thead>
                <tbody>{(events || []).map((e) => (
                  <tr key={e.id}>
                    <td><Typography sx={{ fontSize: 13, color: 'grey.300', whiteSpace: 'nowrap' }}>{fmt(e.at)}</Typography></td>
                    <td><Typography sx={{ fontSize: 13.5, fontWeight: 600, color: ALERT_TYPES.has(e.type) ? '#fbbf24' : '#fff' }}>{EVENT_LABEL[e.type] || e.type}</Typography></td>
                    <td><Typography sx={{ fontSize: 13 }}>{e.email || '—'}</Typography>{e.actor_email && e.actor_email !== e.email ? <Typography sx={{ fontSize: 12, color: 'grey.500' }}>da {e.actor_email}</Typography> : null}</td>
                    <td><Typography sx={{ fontSize: 12.5, color: 'grey.400' }}>{e.ip || '—'}</Typography></td>
                    <td><Typography sx={{ fontSize: 12.5, color: 'grey.400', maxWidth: 360, overflowWrap: 'anywhere' }}>{Object.entries(e.details || {}).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ')}</Typography></td>
                  </tr>
                ))}</tbody>
              </Box>
              {events && !events.length ? <Typography sx={{ color: 'grey.500', fontSize: 14 }}>Nessun evento.</Typography> : null}
            </Box>
          </Box>
        </>
      ) : null}
    </Box>
  );
};

export default SecurityPage;
