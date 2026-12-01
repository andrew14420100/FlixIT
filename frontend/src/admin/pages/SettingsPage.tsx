// @ts-nocheck
import React, { useState } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import CircularProgress from '@mui/material/CircularProgress';
import RefreshIcon from '@mui/icons-material/Refresh';

const authHeaders = () => ({ Authorization: 'Bearer ' + localStorage.getItem('admin_token'), 'Content-Type': 'application/json' });

const SettingsPage: React.FC = () => {
  const [refreshing, setRefreshing] = useState(false);
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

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
      </Stack>

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack((s) => ({ ...s, open: false }))}>
        <Alert severity={snack.severity} onClose={() => setSnack((s) => ({ ...s, open: false }))}>{snack.message}</Alert>
      </Snackbar>
    </Box>
  );
};

export default SettingsPage;
