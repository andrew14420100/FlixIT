// @ts-nocheck
import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import CircularProgress from '@mui/material/CircularProgress';
import RefreshIcon from '@mui/icons-material/Refresh';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import TorrentSourcesPanel from './TorrentSourcesPanel';
import AutoFeedsPanel from './AutoFeedsPanel';

const authHeaders = () => ({ Authorization: 'Bearer ' + localStorage.getItem('admin_token'), 'Content-Type': 'application/json' });

const SettingsPage: React.FC = () => {
  const [refreshing, setRefreshing] = useState(false);
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

  // WebTorrent: interruttore dedicato, separato dal resto della riproduzione.
  const [torrent, setTorrent] = useState<{ enabled: boolean; forced_off_by_env?: boolean } | null>(null);
  const [torrentSaving, setTorrentSaving] = useState(false);
  useEffect(() => {
    fetch('/api/admin/torrent/settings', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setTorrent(d))
      .catch(() => {});
  }, []);
  const toggleTorrent = async (enabled: boolean) => {
    setTorrentSaving(true);
    try {
      const res = await fetch('/api/admin/torrent/settings', { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ enabled }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Salvataggio non riuscito');
      setTorrent(data);
      setSnack({ open: true, message: enabled ? 'Streaming WebTorrent attivato' : 'Streaming WebTorrent disattivato', severity: 'success' });
    } catch (e: any) {
      setSnack({ open: true, message: e.message, severity: 'error' });
    } finally {
      setTorrentSaving(false);
    }
  };

  const refreshCatalog = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/admin/settings/refresh-catalog', { method: 'POST', headers: authHeaders() });
      if (!res.ok) throw new Error('Aggiornamento catalogo fallito');
      setSnack({ open: true, message: 'Cache del catalogo aggiornata', severity: 'success' });
    } catch (e: any) {
      setSnack({ open: true, message: e.message, severity: 'error' });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Box data-testid="admin-settings-page">
      <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>Impostazioni</Typography>
      <Typography sx={{ color: 'text.secondary', mb: 4 }}>Catalogo e riproduzione.</Typography>

      <Stack spacing={3}>
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>Catalogo</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 14, mb: 2 }}>
            Titoli, locandine e trailer arrivano da TMDB. Il pulsante svuota la cache e ricostruisce le righe della home.
          </Typography>
          <Button variant="outlined" startIcon={refreshing ? <CircularProgress size={16} /> : <RefreshIcon />} onClick={refreshCatalog} disabled={refreshing} data-testid="refresh-catalog-button">
            Aggiorna ora
          </Button>
        </Paper>

        <Paper sx={{ p: 3 }} data-testid="player-settings-card">
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>Riproduzione</Typography>
          <Alert severity="info">
            Il sito non ha fonti video esterne. Si possono riprodurre solo i video caricati nella libreria locale (FlixIT Studio); per gli altri titoli il player mostra "Nessuna fonte video disponibile".
          </Alert>
        </Paper>

        <Paper sx={{ p: 3 }} data-testid="webtorrent-settings-card">
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>Streaming P2P (WebTorrent)</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 14, mb: 2 }}>
            Riproduce nel player i titoli che hanno una sorgente torrent autorizzata (oggi: contenuti a licenza aperta come Big Buck Bunny). Quando è spento, il pulsante «Guarda» non compare e il player non usa mai il torrent.
          </Typography>
          <FormControlLabel
            control={
              <Switch
                checked={!!torrent?.enabled}
                disabled={!torrent || torrentSaving || !!torrent?.forced_off_by_env}
                onChange={(e) => toggleTorrent(e.target.checked)}
                inputProps={{ 'data-testid': 'webtorrent-toggle' } as any}
              />
            }
            label={torrent ? (torrent.enabled ? 'Attivo' : 'Disattivato') : 'Caricamento…'}
          />
          {torrent?.forced_off_by_env ? (
            <Alert severity="warning" sx={{ mt: 1 }}>Spento dal server (FLIXIT_WEBTORRENT=off).</Alert>
          ) : null}
          <AutoFeedsPanel notify={(message, severity = 'success') => setSnack({ open: true, message, severity })} />
          <TorrentSourcesPanel notify={(message, severity = 'success') => setSnack({ open: true, message, severity })} />
        </Paper>
      </Stack>

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack((s) => ({ ...s, open: false }))}>
        <Alert severity={snack.severity} onClose={() => setSnack((s) => ({ ...s, open: false }))}>{snack.message}</Alert>
      </Snackbar>
    </Box>
  );
};

export default SettingsPage;
