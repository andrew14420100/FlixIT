// @ts-nocheck
/**
 * Fonti automatiche (pannello admin > Impostazioni > Streaming P2P).
 * L'admin inserisce solo la fonte; il sito cerca da solo i titoli del catalogo,
 * controlla la licenza di ogni contenuto e collega il torrent ufficiale.
 */
import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Switch from '@mui/material/Switch';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { api, fieldSx, redBtn } from './shared';

function feedUrl(row) {
  if (row.kind === 'ia_collection') return 'https://archive.org/details/' + row.value;
  if (row.kind === 'ia_creator') return 'https://archive.org/search?query=' + encodeURIComponent('creator:"' + row.value + '"');
  return 'https://archive.org/details/movies';
}

export function JackettDiagnosticsPanel() {
  const [jackettStatus, setJackettStatus] = useState('');
  const [jackettChecking, setJackettChecking] = useState(false);
  const checkJackett = async () => {
    setJackettChecking(true);
    setJackettStatus('');
    try {
      const result = await api('/api/admin/torrent/jackett/status');
      const labels = {
        not_configured: 'Configurazione mancante sul server.',
        invalid_configuration: 'URL Jackett non valido: usare un’origine HTTPS.',
        access_denied: 'Accesso negato da Jackett.',
        unexpected_http_status: 'Risposta HTTP inattesa.',
        unexpected_response: 'Il server non ha restituito le capacità Torznab.',
        unreachable: 'Jackett non raggiungibile o timeout.',
        capabilities_reachable: 'Endpoint delle capacità raggiungibile; ricerca e validità delle sorgenti non verificate.',
      };
      setJackettStatus(labels[result.status] || 'Risposta non riconosciuta.');
    } catch {
      setJackettStatus('Controllo non disponibile. Verifica il backend e la sessione admin.');
    } finally {
      setJackettChecking(false);
    }
  };

  return (
      <Box sx={{ mb: 3, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2 }} data-testid="jackett-diagnostics">
        <Typography sx={{ fontWeight: 600 }}>Jackett · Diagnostica sperimentale</Typography>
        <Typography sx={{ color: 'text.secondary', fontSize: 13, mb: 1.5 }}>
          Verifica la connessione al servizio configurato sul server. Non aggiunge fonti, non avvia ricerche e non modifica il catalogo.
        </Typography>
        <Button variant="outlined" disabled={jackettChecking} onClick={checkJackett} data-testid="jackett-check">
          {jackettChecking ? 'Verifica in corso…' : 'Verifica connessione'}
        </Button>
        <Typography role="status" aria-live="polite" sx={{ mt: 1, fontSize: 13 }}>{jackettStatus}</Typography>
      </Box>
  );
}

export default function AutoFeedsPanel({ notify }) {
  const [items, setItems] = useState(null);
  const [value, setValue] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const load = () => api('/api/admin/torrent/feeds').then((d) => setItems(d.items || [])).catch((e) => { setItems([]); setError(e.message); });
  useEffect(() => { load(); }, []);

  const add = async () => {
    setError('');
    if (value.trim().length < 2) return;
    setAdding(true);
    try {
      const row = await api('/api/admin/torrent/feeds', { method: 'POST', body: JSON.stringify({ input: value.trim() }) });
      setValue('');
      notify?.('Fonte aggiunta: ' + row.label, 'success');
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setAdding(false);
    }
  };

  const toggle = async (row) => {
    try {
      const upd = await api(`/api/admin/torrent/feeds/${row.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !row.enabled }) });
      setItems((list) => list.map((r) => (r.id === row.id ? upd : r)));
    } catch (e) { notify?.(e.message, 'error'); }
  };

  const remove = async (row) => {
    try {
      await api(`/api/admin/torrent/feeds/${row.id}`, { method: 'DELETE' });
      setItems((list) => list.filter((r) => r.id !== row.id));
      notify?.('Fonte rimossa', 'success');
    } catch (e) { notify?.(e.message, 'error'); }
  };

  return (
    <Box sx={{ mt: 3 }} data-testid="auto-feeds-panel">
      <JackettDiagnosticsPanel />
      <Typography sx={{ fontWeight: 600 }}>Fonti automatiche</Typography>
      <Typography sx={{ color: 'text.secondary', fontSize: 13, mb: 1.5 }}>
        Inserisci solo la fonte: il sito cerca da solo i film del catalogo, controlla la licenza di ogni contenuto
        (pubblico dominio o Creative Commons senza NC) e collega il torrent ufficiale. Il pulsante «Guarda» compare da solo.
      </Typography>

      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', mb: 1.5 }}>
        <TextField
          fullWidth
          size="small"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
          placeholder="https://archive.org/details/feature_films  oppure  creator:Blender Foundation"
          sx={fieldSx}
          inputProps={{ 'data-testid': 'auto-feed-input' }}
        />
        <Button startIcon={adding ? null : <AddIcon />} onClick={add} disabled={adding} variant="contained" sx={{ ...redBtn, whiteSpace: 'nowrap', minWidth: 120 }} data-testid="auto-feed-add">
          {adding ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Aggiungi'}
        </Button>
      </Box>
      {error ? <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>{error}</Alert> : null}

      {items === null ? (
        <CircularProgress size={20} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {items.map((row) => (
            <Box key={row.id} data-testid="auto-feed-row" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.2, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontWeight: 600, fontSize: 14 }}>{row.label}</Typography>
                <Typography noWrap sx={{ fontSize: 12, color: 'grey.500' }}>
                  {row.kind === 'ia_all' ? 'Tutto Internet Archive' : row.kind === 'ia_creator' ? 'Autore su Internet Archive' : 'Collezione Internet Archive: ' + row.value}
                  {' · '}{row.titles_found} {row.titles_found === 1 ? 'titolo collegato' : 'titoli collegati'}
                </Typography>
              </Box>
              <Tooltip title="Apri la fonte">
                <IconButton size="small" component="a" href={feedUrl(row)} target="_blank" rel="noopener noreferrer"><OpenInNewIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title={row.enabled ? 'Attiva: clic per disattivare' : 'Disattivata: clic per attivare'}>
                <Switch size="small" checked={!!row.enabled} onChange={() => toggle(row)} />
              </Tooltip>
              {row.removable ? (
                <Tooltip title="Rimuovi">
                  <IconButton size="small" onClick={() => remove(row)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Tooltip>
              ) : <Box sx={{ width: 34 }} />}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
