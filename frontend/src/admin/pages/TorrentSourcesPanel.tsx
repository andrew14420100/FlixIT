import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import TmdbPicker from './TmdbPicker';
import { api, dialogPaper, fieldSx, ghostBtn, redBtn } from './shared';

const EMPTY = { hls_url: '', origin: '', season: '', episode: '', trailer_duration: 90 };
export default function TorrentSourcesPanel({ notify }) {
  const [bunnyImports, setBunnyImports] = useState([]);
  const [bunnyImport, setBunnyImport] = useState(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api('/api/admin/torrent/sources')
    .then(data => setBunnyImports(data.bunny_imports || []))
    .catch(() => setError('Verifica dei titoli Bunny non riuscita.'));
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 60000);
    return () => window.clearInterval(timer);
  }, []);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const close = () => { setOpen(false); setPicked(null); setBunnyImport(null); setForm(EMPTY); setError(''); };
  const openImport = (row) => {
    setBunnyImport(row);
    setForm({ ...EMPTY, hls_url: row.hls_url, origin: 'Bunny Stream' });
    setOpen(true);
  };

  const save = async () => {
    setError('');
    if (!picked) return setError('Scegli il titolo da TMDB.');
    if (!form.hls_url.trim()) return setError('Video non disponibile.');
    const isTv = picked.type === 'tv';
    const body = {
      media_type: isTv ? 'tv' : 'movie',
      tmdb_id: Number(picked.tmdbId),
      title: picked.title,
      hls_url: form.hls_url.trim(),
      trailer_duration: Number(form.trailer_duration),
      origin: form.origin.trim(),
      enabled: true,
      ...(bunnyImport ? { bunny_import_id: bunnyImport.id } : {}),
      ...(isTv ? { season: Number(form.season) || null, episode: Number(form.episode) || null } : {}),
    };
    setSaving(true);
    try {
      await api('/api/admin/torrent/sources', { method: 'POST', body: JSON.stringify(body) });
      notify?.('Video associato a ' + picked.title, 'success');
      close();
      load();
    } catch (e) {
      setError(e.message || 'Salvataggio non riuscito. Controlla il titolo.');
    } finally {
      setSaving(false);
    }
  };

  if (!open && !bunnyImports.length) return error ? <Alert severity="warning">{error}</Alert> : null;
  return (
    <Box>
      <Typography variant="h6">Titoli da identificare</Typography>
        {bunnyImports.map((row) => (
          <Box key={row.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography noWrap sx={{ fontSize: 13 }}>{row.title}</Typography>
            <Button size="small" onClick={() => openImport(row)}>Associa</Button>
          </Box>
        ))}
      <Dialog open={open} onClose={close} PaperProps={dialogPaper} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 700 }}>Associa video Bunny</DialogTitle>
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
