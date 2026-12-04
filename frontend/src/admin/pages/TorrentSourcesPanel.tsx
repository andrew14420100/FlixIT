// @ts-nocheck
/**
 * Sorgenti torrent inserite a mano (pannello admin > Impostazioni > Streaming P2P).
 * Ogni sorgente collega un magnet a un titolo TMDB: il pulsante «Guarda» del sito compare da solo
 * su quel titolo. La licenza non si scrive: la verifica il server (catalogo a licenza aperta o
 * torrent ufficiale di Internet Archive) e rifiuta i torrent di cui non può verificare i diritti.
 */
import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Switch from '@mui/material/Switch';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import TmdbPicker from './TmdbPicker';
import { api, dialogPaper, fieldSx, fmt, ghostBtn, redBtn } from './shared';

const EMPTY = { magnet: '', origin: '', file_hint: '', torrent_url: '', webseeds: '', season: '', episode: '' };

export default function TorrentSourcesPanel({ notify }) {
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api('/api/admin/torrent/sources').then((d) => setItems(d.items || [])).catch(() => setItems([]));
  useEffect(() => { load(); }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const close = () => { setOpen(false); setPicked(null); setForm(EMPTY); setError(''); };

  const save = async () => {
    setError('');
    if (!picked) return setError('Scegli il titolo da TMDB.');
    if (!form.magnet.trim().startsWith('magnet:?')) return setError('Incolla un magnet link valido (inizia con magnet:?).');
    const isTv = picked.type === 'tv';
    const body = {
      media_type: isTv ? 'tv' : 'movie',
      tmdb_id: Number(picked.tmdbId),
      title: picked.title,
      magnet: form.magnet.trim(),
      origin: form.origin.trim(),
      file_hint: form.file_hint.trim(),
      torrent_url: form.torrent_url.trim(),
      webseeds: form.webseeds.split(/\s+/).map((s) => s.trim()).filter(Boolean),
      enabled: true,
      ...(isTv ? { season: Number(form.season) || null, episode: Number(form.episode) || null } : {}),
    };
    setSaving(true);
    try {
      await api('/api/admin/torrent/sources', { method: 'POST', body: JSON.stringify(body) });
      notify?.('Sorgente aggiunta: «Guarda» è attivo su ' + picked.title, 'success');
      close();
      load();
    } catch (e) {
      setError(e.message || 'Salvataggio non riuscito. Controlla i campi (magnet e indirizzi https).');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (row) => {
    try {
      const upd = await api(`/api/admin/torrent/sources/${row.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !row.enabled }) });
      setItems((list) => list.map((r) => (r.id === row.id ? upd : r)));
    } catch (e) { notify?.(e.message, 'error'); }
  };

  const remove = async (row) => {
    try {
      await api(`/api/admin/torrent/sources/${row.id}`, { method: 'DELETE' });
      setItems((list) => list.filter((r) => r.id !== row.id));
      notify?.('Sorgente rimossa', 'success');
    } catch (e) { notify?.(e.message, 'error'); }
  };

  return (
    <Box sx={{ mt: 3 }} data-testid="torrent-sources-panel">
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1.5 }}>
        <Box>
          <Typography sx={{ fontWeight: 600 }}>Sorgenti inserite a mano</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 13 }}>
            Solo contenuti che puoi distribuire legalmente (pubblico dominio, Creative Commons o con permesso del titolare).
          </Typography>
        </Box>
        <Button startIcon={<AddIcon />} onClick={() => setOpen(true)} sx={redBtn} variant="contained" data-testid="torrent-source-add">
          Aggiungi sorgente
        </Button>
      </Box>

      {items === null ? (
        <CircularProgress size={20} />
      ) : items.length === 0 ? (
        <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>Nessuna sorgente inserita a mano.</Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {items.map((row) => (
            <Box key={row.id} data-testid="torrent-source-row" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.2, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontWeight: 600, fontSize: 14 }}>
                  {row.title}
                  {row.media_type === 'tv' ? ` · S${row.season}E${row.episode}` : ''}
                </Typography>
                <Typography noWrap sx={{ fontSize: 12, color: 'grey.500' }}>
                  TMDB {row.tmdb_id} · {row.license} · aggiunta {fmt(row.created_at)}
                </Typography>
              </Box>
              <Chip size="small" label={row.media_type === 'tv' ? 'Serie' : 'Film'} sx={{ bgcolor: 'rgba(255,255,255,0.08)', color: '#ddd' }} />
              {/^https?:\/\//.test(row.origin || '') ? (
                <Tooltip title="Apri la fonte ufficiale">
                  <IconButton size="small" component="a" href={row.origin} target="_blank" rel="noopener noreferrer"><OpenInNewIcon fontSize="small" /></IconButton>
                </Tooltip>
              ) : null}
              <Tooltip title={row.enabled ? 'Attiva: clic per disattivare' : 'Disattivata: clic per attivare'}>
                <Switch size="small" checked={!!row.enabled} onChange={() => toggle(row)} />
              </Tooltip>
              <Tooltip title="Rimuovi">
                <IconButton size="small" onClick={() => remove(row)} data-testid="torrent-source-delete"><DeleteOutlineIcon fontSize="small" /></IconButton>
              </Tooltip>
            </Box>
          ))}
        </Box>
      )}

      <Dialog open={open} onClose={close} PaperProps={dialogPaper} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 700 }}>Aggiungi una sorgente autorizzata</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
          {picked ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Chip label={`${picked.title} · ${picked.type === 'tv' ? 'Serie' : 'Film'} · TMDB ${picked.tmdbId}`} onDelete={() => setPicked(null)} sx={{ bgcolor: 'rgba(229,9,20,0.15)', color: '#fff' }} />
            </Box>
          ) : (
            <TmdbPicker onPick={setPicked} testId="torrent-source-picker" />
          )}
          {picked?.type === 'tv' ? (
            <Box sx={{ display: 'flex', gap: 2 }}>
              <TextField label="Stagione" type="number" size="small" value={form.season} onChange={set('season')} sx={fieldSx} />
              <TextField label="Episodio" type="number" size="small" value={form.episode} onChange={set('episode')} sx={fieldSx} />
            </Box>
          ) : null}
          <TextField label="Magnet link" required multiline minRows={2} size="small" value={form.magnet} onChange={set('magnet')} sx={fieldSx} placeholder="magnet:?xt=urn:btih:..." inputProps={{ 'data-testid': 'torrent-source-magnet' }} />
          <TextField label="Fonte ufficiale" size="small" value={form.origin} onChange={set('origin')} sx={fieldSx} placeholder="Pagina del distributore da cui hai preso il magnet" helperText="Se la lasci vuota la compila il sito con la fonte verificata." inputProps={{ 'data-testid': 'torrent-source-origin' }} />
          <Typography sx={{ fontSize: 12, color: 'grey.500' }}>I diritti li verifica il sito: accetta i torrent del catalogo a licenza aperta e i torrent ufficiali di Internet Archive con licenza libera o di pubblico dominio.</Typography>
          <Typography sx={{ fontSize: 12, color: 'grey.500', mt: 1 }}>Facoltativi</Typography>
          <TextField label="Nome del file video" size="small" value={form.file_hint} onChange={set('file_hint')} sx={fieldSx} placeholder="Se il torrent contiene più video, es. film.mp4" />
          <TextField label="File .torrent ufficiale (https)" size="small" value={form.torrent_url} onChange={set('torrent_url')} sx={fieldSx} helperText="Con questo e il web seed, il video parte anche sulle reti che bloccano i tracker." />
          <TextField label="Web seed (https, uno per riga)" multiline size="small" value={form.webseeds} onChange={set('webseeds')} sx={fieldSx} />
          {error ? <Alert severity="error">{error}</Alert> : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={close} variant="outlined" sx={ghostBtn}>Annulla</Button>
          <Button onClick={save} disabled={saving} variant="contained" sx={redBtn} data-testid="torrent-source-save">
            {saving ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Salva'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
