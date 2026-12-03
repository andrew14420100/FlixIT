// @ts-nocheck
/**
 * Team: amministratori, ruoli e permessi. Solo il superadmin vede questa pagina.
 * Un ruolo è un insieme di permessi; ogni amministratore ha un ruolo.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import CircularProgress from '@mui/material/CircularProgress';
import { useAuth } from '../context/AuthContext';
import { api, cardSx, dialogPaper, fieldSx, redBtn, tableSx, fmt } from './shared';

function RoleDialog({ role, groups, onClose, onSaved }) {
  const [name, setName] = useState(role?.name || '');
  const [description, setDescription] = useState(role?.description || '');
  const [perms, setPerms] = useState(role?.permissions || {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      const body = JSON.stringify({ name: name.trim(), description: description.trim(), permissions: perms });
      await api(role?.id ? `/api/admin/roles/${role.id}` : '/api/admin/roles', { method: role?.id ? 'PUT' : 'POST', body });
      onSaved(role?.id ? 'Ruolo aggiornato' : 'Ruolo creato');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const toggleGroup = (group, value) => setPerms((p) => ({ ...p, ...Object.fromEntries(group.items.map((i) => [i.key, value])) }));
  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="md" fullWidth PaperProps={dialogPaper}>
      <DialogTitle sx={{ color: '#fff', fontWeight: 800 }}>{role?.id ? `Ruolo · ${role.name}` : 'Nuovo ruolo'}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 2fr' }, pt: 1 }}>
          <TextField label="Nome" value={name} onChange={(e) => setName(e.target.value)} sx={fieldSx} required />
          <TextField label="Descrizione" value={description} onChange={(e) => setDescription(e.target.value)} sx={fieldSx} />
        </Box>
        {groups.map((group) => {
          const all = group.items.every((i) => perms[i.key]);
          return (
            <Box key={group.id} component="fieldset" sx={{ border: '1px solid rgba(255,255,255,.08)', borderRadius: 2, p: 1.5, m: 0 }}>
              <Box component="legend" sx={{ px: .5, color: '#fff', fontWeight: 700, fontSize: 14 }}>{group.label}</Box>
              <Button size="small" onClick={() => toggleGroup(group, !all)} sx={{ color: 'grey.400', textTransform: 'none', float: 'right', mt: -1 }}>{all ? 'Togli tutti' : 'Seleziona tutti'}</Button>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 2 }}>
                {group.items.map((item) => (
                  <Box key={item.key} component="label" sx={{ display: 'flex', alignItems: 'center', gap: .5, color: 'rgba(255,255,255,.82)', fontSize: 14, cursor: 'pointer' }}>
                    <Checkbox size="small" checked={Boolean(perms[item.key])} onChange={(e) => setPerms((p) => ({ ...p, [item.key]: e.target.checked }))} sx={{ color: 'grey.600', '&.Mui-checked': { color: '#e50914' } }} />
                    {item.label}
                  </Box>
                ))}
              </Box>
            </Box>
          );
        })}
        <Typography sx={{ color: 'grey.500', fontSize: 12.5 }}>Gestire amministratori, ruoli e impostazioni di sicurezza resta sempre riservato al superadmin.</Typography>
        {error ? <Alert severity="error">{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button disabled={busy} onClick={onClose} sx={{ color: 'grey.400', textTransform: 'none' }}>Annulla</Button>
        <Button disabled={busy || name.trim().length < 2} onClick={save} variant="contained" sx={redBtn}>{busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Salva ruolo'}</Button>
      </DialogActions>
    </Dialog>
  );
}

function InviteAdminDialog({ roles, onClose, onDone }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [roleId, setRoleId] = useState(roles.find((r) => r.id === 'lettura')?.id || roles[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const submit = async () => {
    setBusy(true); setError('');
    try {
      setResult(await api('/api/admin/invites', { method: 'POST', body: JSON.stringify({ email: email.trim(), name: name.trim(), role: 'admin', admin_role_id: roleId, days: 3 }) }));
      onDone();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={() => !busy && onClose()} PaperProps={{ ...dialogPaper, sx: { ...(dialogPaper?.sx || {}), width: 'min(560px, calc(100% - 28px))' } }}>
      <DialogTitle sx={{ color: '#fff', fontWeight: 800 }}>{result ? 'Invito pronto' : 'Invita un amministratore'}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '10px !important' }}>
        {result ? (
          <>
            <Typography sx={{ color: 'grey.300', fontSize: 14 }}>Manda il link alla persona. Vale una volta sola e scade il {fmt(result.invite?.expires_at)}.</Typography>
            <TextField value={result.url} InputProps={{ readOnly: true }} inputProps={{ 'aria-label': 'Link di invito' }} sx={fieldSx} onFocus={(e) => e.target.select()} />
          </>
        ) : (
          <>
            <TextField type="email" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} sx={fieldSx} required />
            <TextField label="Nome (facoltativo)" value={name} onChange={(e) => setName(e.target.value)} sx={fieldSx} />
            <TextField select label="Ruolo" value={roleId} onChange={(e) => setRoleId(e.target.value)} sx={fieldSx}>
              {roles.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
            </TextField>
            {error ? <Alert severity="error">{error}</Alert> : null}
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        {result ? <>
          <Button onClick={() => navigator.clipboard?.writeText(result.url)} sx={{ color: '#fff', textTransform: 'none' }}>Copia link</Button>
          <Button variant="contained" onClick={onClose} sx={redBtn}>Fatto</Button>
        </> : <>
          <Button disabled={busy} onClick={onClose} sx={{ color: 'grey.400', textTransform: 'none' }}>Annulla</Button>
          <Button disabled={busy || !email.trim() || !roleId} onClick={submit} variant="contained" sx={redBtn}>{busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Crea invito'}</Button>
        </>}
      </DialogActions>
    </Dialog>
  );
}

const TeamPage: React.FC = () => {
  const { user: me } = useAuth();
  const [admins, setAdmins] = useState(null);
  const [roles, setRoles] = useState([]);
  const [groups, setGroups] = useState([]);
  const [editing, setEditing] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [snack, setSnack] = useState(null);
  const notify = (message, severity = 'success') => setSnack({ message, severity });

  const load = useCallback(() => {
    api('/api/admin/admins').then((d) => setAdmins(d.items || [])).catch((e) => notify(e.message, 'error'));
    api('/api/admin/roles').then((d) => { setRoles(d.items || []); setGroups(d.groups || []); }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  if (me && me.role !== 'superadmin') return <Alert severity="info">Questa sezione è riservata al superadmin.</Alert>;

  const assign = (a, roleId) => api(`/api/admin/admins/${a.id}/role`, { method: 'PUT', body: JSON.stringify({ admin_role_id: roleId }) })
    .then(() => { notify(`Ruolo di ${a.email} aggiornato: dovrà accedere di nuovo`); load(); }).catch((e) => notify(e.message, 'error'));
  const demote = (a) => { if (window.confirm(`Togliere a ${a.email} l'accesso al pannello? Resterà un utente normale.`)) api(`/api/admin/admins/${a.id}/demote`, { method: 'POST' }).then(() => { notify('Accesso al pannello tolto'); load(); }).catch((e) => notify(e.message, 'error')); };
  const removeRole = (r) => { if (window.confirm(`Eliminare il ruolo «${r.name}»?`)) api(`/api/admin/roles/${r.id}`, { method: 'DELETE' }).then(() => { notify('Ruolo eliminato'); load(); }).catch((e) => notify(e.message, 'error')); };

  return (
    <Box data-testid="admin-team-page" sx={{ display: 'grid', gap: 3 }}>
      <Box sx={{ ...cardSx, p: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <Box>
            <Typography sx={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>Amministratori</Typography>
            <Typography sx={{ color: 'grey.500', fontSize: 13.5 }}>Ogni amministratore vede e fa solo quello che il suo ruolo permette.</Typography>
          </Box>
          <Button variant="contained" onClick={() => setInviting(true)} sx={redBtn} data-testid="team-invite-admin">Invita amministratore</Button>
        </Box>
        {!admins ? <CircularProgress sx={{ color: '#e50914' }} /> : (
          <Box sx={{ overflowX: 'auto' }}>
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Persona</th><th>Ruolo</th><th>Verifica in 2 passaggi</th><th>Ultimo accesso</th><th style={{ textAlign: 'right' }}>Azioni</th></tr></thead>
              <tbody>{admins.map((a) => (
                <tr key={a.id}>
                  <td><Typography sx={{ fontWeight: 600, fontSize: 14 }}>{a.name || '—'}</Typography><Typography sx={{ color: 'grey.500', fontSize: 12.5 }}>{a.email}</Typography></td>
                  <td>{a.role === 'superadmin' ? <Typography sx={{ fontSize: 13.5, color: '#ff8a90', fontWeight: 600 }}>Superadmin</Typography> : (
                    <TextField select size="small" value={a.admin_role?.id || ''} onChange={(e) => assign(a, e.target.value)} sx={{ ...fieldSx, minWidth: 210 }} inputProps={{ 'aria-label': `Ruolo di ${a.email}` }}>
                      {!a.admin_role ? <MenuItem value="" disabled>Nessun ruolo</MenuItem> : null}
                      {roles.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
                    </TextField>
                  )}</td>
                  <td><Typography sx={{ fontSize: 13.5, color: a.mfa_enabled ? '#86efac' : '#fbbf24' }}>{a.mfa_enabled ? 'Attiva' : 'Non attiva'}</Typography>{a.locked ? <Typography sx={{ fontSize: 12, color: '#ff8a90' }}>Account bloccato</Typography> : null}</td>
                  <td><Typography sx={{ fontSize: 13, color: 'grey.400' }}>{fmt(a.last_login_at)}</Typography></td>
                  <td style={{ textAlign: 'right' }}>{a.role === 'admin' ? <Button size="small" onClick={() => demote(a)} sx={{ color: '#ff8a90', textTransform: 'none' }}>Togli accesso</Button> : null}</td>
                </tr>
              ))}</tbody>
            </Box>
          </Box>
        )}
      </Box>

      <Box sx={{ ...cardSx, p: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <Box>
            <Typography sx={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>Ruoli</Typography>
            <Typography sx={{ color: 'grey.500', fontSize: 13.5 }}>Quelli predefiniti si possono modificare ma non eliminare.</Typography>
          </Box>
          <Button onClick={() => setEditing({})} sx={{ color: '#fff', textTransform: 'none', border: '1px solid rgba(255,255,255,.2)' }}>Nuovo ruolo</Button>
        </Box>
        <Box component="table" sx={tableSx}>
          <thead><tr><th>Ruolo</th><th>Permessi</th><th>Amministratori</th><th style={{ textAlign: 'right' }}>Azioni</th></tr></thead>
          <tbody>{roles.map((r) => (
            <tr key={r.id}>
              <td><Typography sx={{ fontWeight: 600, fontSize: 14 }}>{r.name}</Typography><Typography sx={{ color: 'grey.500', fontSize: 12.5 }}>{r.description}</Typography></td>
              <td><Typography sx={{ fontSize: 13, color: 'grey.300' }}>{Object.values(r.permissions || {}).filter(Boolean).length} su {Object.keys(r.permissions || {}).length}</Typography></td>
              <td><Typography sx={{ fontSize: 13, color: 'grey.300' }}>{r.admins}</Typography></td>
              <td style={{ textAlign: 'right' }}>
                <Button size="small" onClick={() => setEditing(r)} sx={{ color: '#fff', textTransform: 'none' }}>Modifica</Button>
                {!r.builtin ? <Button size="small" onClick={() => removeRole(r)} sx={{ color: '#ff8a90', textTransform: 'none' }}>Elimina</Button> : null}
              </td>
            </tr>
          ))}</tbody>
        </Box>
      </Box>

      {editing ? <RoleDialog role={editing.id ? editing : null} groups={groups} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m); load(); }} /> : null}
      {inviting ? <InviteAdminDialog roles={roles} onClose={() => setInviting(false)} onDone={load} /> : null}
      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>{snack ? <Alert severity={snack.severity} variant="filled" onClose={() => setSnack(null)}>{snack.message}</Alert> : null}</Snackbar>
    </Box>
  );
};

export default TeamPage;
