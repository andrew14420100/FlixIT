// @ts-nocheck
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
import MenuItem from '@mui/material/MenuItem';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import TmdbPicker from './TmdbPicker';
import { api, dialogPaper, fieldSx, fmt, ghostBtn, redBtn } from './shared';

const EMPTY = { hls_url: '', origin: '', season: '', episode: '', trailer_duration: 90 };
const TRAILER_STATES = {
  queued: 'Trailer in coda',
  processing: 'Trailer in elaborazione',
  ready: 'Trailer pronto',
  failed: 'Trailer non riuscito',
  unsupported: 'Sorgente trailer non supportata',
};

export default function TorrentSourcesPanel({ notify }) {
  const [items, setItems] = useState(null);
  const [bunnyImports, setBunnyImports] = useState([]);
  const [bunnyImport, setBunnyImport] = useState(null);
  const [trailerWorkerConfigured, setTrailerWorkerConfigured] = useState(null);
  const [bunnyPage, setBunnyPage] = useState(1);
  const [importingBunny, setImportingBunny] = useState(false);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateRows = (d) => {
    setItems(d.items || []);
    setBunnyImports(d.bunny_imports || []);
    setTrailerWorkerConfigured(d.trailer_worker_configured ?? null);
  };
  const load = () => api('/api/admin/torrent/sources').then(updateRows).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  const trailerPending = items?.some((row) => ['queued', 'processing'].includes(row.generated_trailer?.state));
  useEffect(() => {
    if (!trailerPending) return undefined;
    const timer = window.setInterval(() => {
      api('/api/admin/torrent/sources').then(updateRows).catch(() => {});
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [trailerPending]);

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
    if (!form.hls_url.trim()) return setError('Inserisci l’URL HTTPS della playlist HLS.');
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
      notify?.('Sorgente aggiunta: «Guarda» è attivo su ' + picked.title, 'success');
      close();
      load();
    } catch (e) {
      setError(e.message || 'Salvataggio non riuscito. Controlla l’URL HLS e il titolo.');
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

  const generate = async (row) => {
    try {
      const updated = await api(`/api/admin/torrent/sources/${row.id}/trailer`, {
        method: 'POST',
        body: JSON.stringify({ duration: row.generated_trailer?.duration || 90 }),
      });
      setItems((list) => list.map((item) => item.id === row.id ? updated : item));
    } catch (e) { notify?.(e.message, 'error'); }
  };

  const importBunny = async () => {
    setImportingBunny(true);
    try {
      const result = await api(`/api/admin/torrent/sources/bunny/import?page=${bunnyPage}`, {
        method: 'POST',
      });
      setBunnyPage(result.next_page || 1);
      const summary = [
        result.linked > 0 && `Collegati automaticamente: ${result.linked}`,
        result.imported > 0 && `Video nuovi da Bunny: ${result.imported}`,
      ].filter(Boolean).join(' · ');
      notify?.(summary || 'Nessun nuovo video pronto in questa pagina.', 'success');
      load();
    } catch (e) {
      notify?.(e.message, 'error');
    } finally {
      setImportingBunny(false);
    }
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

      <Box sx={{ mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }}>Video Bunny da associare</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button size="small" sx={ghostBtn} onClick={load}>Aggiorna</Button>
            <Button size="small" sx={ghostBtn} disabled={importingBunny} onClick={importBunny}>
              {importingBunny ? 'Importazione in corso…' : bunnyPage === 1 ? 'Importa da Bunny' : 'Importa altri video'}
            </Button>
          </Box>
        </Box>
        {bunnyImports.map((row) => (
          <Box key={row.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography noWrap sx={{ fontSize: 13 }}>{row.title}</Typography>
            <Button size="small" onClick={() => openImport(row)}>Associa</Button>
          </Box>
        ))}
        {!bunnyImports.length && <Typography sx={{ color: 'text.secondary', fontSize: 13 }}>Nessun video in attesa di associazione.</Typography>}
      </Box>
      {trailerPending && trailerWorkerConfigured === false && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          I trailer restano in coda finché il servizio di generazione non è configurato.
        </Alert>
      )}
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
                {row.generated_trailer && (
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                    {TRAILER_STATES[row.generated_trailer.state]} · {row.generated_trailer.duration} s
                    {row.generated_trailer.error === 'source_short' ? ' · video troppo breve' : ''}
                  </Typography>
                )}
              </Box>
              {row.enabled && row.hls_url && !['queued', 'processing', 'ready'].includes(row.generated_trailer?.state) && (
                <Button size="small" sx={ghostBtn} onClick={() => generate(row)}>
                  {row.generated_trailer?.state === 'failed' ? 'Riprova trailer' : 'Genera trailer'}
                </Button>
              )}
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
        <DialogTitle sx={{ fontWeight: 700 }}>{bunnyImport ? 'Associa video Bunny' : 'Aggiungi una sorgente HLS'}</DialogTitle>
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
          <TextField label="URL HLS" required multiline minRows={2} size="small" value={form.hls_url} onChange={set('hls_url')} sx={fieldSx} placeholder="https://video.example/playlist.m3u8" inputProps={{ readOnly: !!bunnyImport, 'data-testid': 'torrent-source-hls-url' }} />
          <TextField select label="Durata trailer" size="small" value={form.trailer_duration} onChange={set('trailer_duration')} sx={fieldSx}>
            <MenuItem value={60}>1 minuto</MenuItem>
            <MenuItem value={90}>1 minuto e mezzo</MenuItem>
            <MenuItem value={120}>2 minuti</MenuItem>
          </TextField>
          {!bunnyImport && <TextField label="Fonte ufficiale" size="small" value={form.origin} onChange={set('origin')} sx={fieldSx} placeholder="Pagina del distributore" helperText="Facoltativo." inputProps={{ 'data-testid': 'torrent-source-origin' }} />}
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
