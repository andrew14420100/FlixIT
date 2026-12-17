// @ts-nocheck
/**
 * Sezione «Criptovalute» dell'admin: pagina dedicata e ben visibile nel
 * menu (gruppo Premium e pagamenti). Prima le impostazioni crypto vivevano
 * solo dentro PaymentsPage, ma la rotta payments reindirizzava alla
 * Panoramica: Andrea non le vedeva mai.
 *
 * Qui: impostazioni (link/rete/valuta/indirizzo pubblico, riusa
 * CryptoSettingsCard: salvataggio solo superadmin/admin completo come da
 * backend) + richieste crypto degli utenti (stessa API pagamenti,
 * filtrate provider=crypto lato client: l'API non ha un filtro provider).
 * Le richieste restano «In attesa» finché Andrea verifica il pagamento
 * sul suo wallet e attiva Premium all'utente da Utenti.
 */
import React, { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import CurrencyBitcoinIcon from '@mui/icons-material/CurrencyBitcoin';
import { api, cardSx, fieldSx, euro, STATUS_IT } from './shared';
import { CryptoSettingsCard, PaymentsTable } from './PaymentsPage';

function Stat({ label, value, color = '#fff', testId }) {
  return (
    <Box sx={{ ...cardSx, p: 2.5, flex: '1 1 160px' }} data-testid={testId}>
      <Typography sx={{ color: 'grey.500', fontSize: 12.5, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</Typography>
      <Typography sx={{ color, fontSize: 28, fontWeight: 800, mt: 0.5, lineHeight: 1 }}>{value}</Typography>
    </Box>
  );
}

const CryptoPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [snack, setSnack] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api(`/api/admin/payments?status=${status}&q=${encodeURIComponent(q)}`)
        .then((d) => { if (alive) setData(d); })
        .catch(() => { if (alive) setData({ items: [] }); });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [status, q]);

  const items = useMemo(
    () => (data?.items || []).filter((t) => t.provider === 'crypto'),
    [data],
  );
  const pending = items.filter((t) => t.status === 'pending').length;
  const paid = items.filter((t) => t.status === 'paid');
  const paidTotal = paid.reduce((sum, t) => sum + (Number(t.amount_cents) || 0), 0);

  return (
    <Box data-testid="admin-crypto-page">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 0.5 }}>
        <CurrencyBitcoinIcon sx={{ color: '#f7931a', fontSize: 30 }} />
        <Typography sx={{ color: '#fff', fontSize: 22, fontWeight: 800 }}>Criptovalute</Typography>
      </Box>
      <Typography sx={{ color: 'grey.500', fontSize: 13.5, mb: 3, maxWidth: 860 }}>
        Wallet Phantom personale con Solana Pay USDC: link HTTPS facoltativo, verifica automatica on-chain,
        Devnet di collaudo e mainnet bloccata finché il flag server non viene attivato. Mai chiave privata o seed.
      </Typography>

      <CryptoSettingsCard onSnack={setSnack} />

      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}>
        <Stat label="Richieste crypto" value={data ? items.length : '—'} testId="crypto-stat-total" />
        <Stat label="In attesa di verifica" value={data ? pending : '—'} color="#fbbf24" testId="crypto-stat-pending" />
        <Stat label="Pagate" value={data ? paid.length : '—'} color="#4ade80" testId="crypto-stat-paid" />
        <Stat label="Totale pagato" value={data ? euro(paidTotal) : '—'} color="#f7931a" testId="crypto-stat-revenue" />
      </Box>

      <Box sx={{ ...cardSx, p: 2.5 }}>
        <Typography sx={{ color: '#fff', fontSize: 17, fontWeight: 800, mb: 2 }}>Richieste crypto</Typography>
        <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <TextField size="small" placeholder="Cerca per email o ID" value={q} onChange={(e) => setQ(e.target.value)}
            inputProps={{ 'data-testid': 'crypto-search-input' }} sx={{ ...fieldSx, minWidth: 280 }} />
          <TextField size="small" select value={status} onChange={(e) => setStatus(e.target.value)}
            inputProps={{ 'data-testid': 'crypto-status-filter' }} sx={{ ...fieldSx, minWidth: 180 }}>
            <MenuItem value="">Tutti gli stati</MenuItem>
            {Object.entries(STATUS_IT).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
          </TextField>
        </Box>
        {!data ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress sx={{ color: '#f7931a' }} /></Box>
        ) : items.length === 0 ? (
          <Typography sx={{ color: 'grey.500', textAlign: 'center', py: 4 }} data-testid="crypto-empty">
            Nessuna richiesta crypto{status || q ? ' con questi filtri' : ' per ora'}: quando un utente sceglie Crypto nel Premium, la sua richiesta compare qui «In attesa».
          </Typography>
        ) : (
          <Box sx={{ overflowX: 'auto' }}><PaymentsTable items={items} onRefund={() => {}} onCryptoManualVerify={async (t) => {
              try { await api(`/api/admin/payments/${t.id}/crypto-manual-verify`, { method: 'POST', body: JSON.stringify({ note: 'Verifica manuale admin sul wallet', signature: t.crypto_signature || '' }) });
                setSnack({ severity: 'success', message: 'Premium attivato dopo verifica manuale' }); setQ((v) => v + '');
              } catch (e) { setSnack({ severity: 'error', message: e.message }); }
            }} /></Box>
        )}
      </Box>

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {snack && <Alert severity={snack.severity} variant="filled" onClose={() => setSnack(null)} data-testid="crypto-snackbar">{snack.message}</Alert>}
      </Snackbar>
    </Box>
  );
};

export default CryptoPage;
