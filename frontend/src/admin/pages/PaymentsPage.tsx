// @ts-nocheck
import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import ReplayIcon from '@mui/icons-material/Replay';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import CurrencyBitcoinIcon from '@mui/icons-material/CurrencyBitcoin';
import { api, cardSx, dialogPaper, fieldSx, redBtn, tableSx, fmt, euro, STATUS_IT, STATUS_COLOR } from './shared';

function Stat({ label, value, color = '#fff', testId }) {
  return (<Box sx={{ ...cardSx, p: 2.5, flex: '1 1 160px' }} data-testid={testId}><Typography sx={{ color: 'grey.500', fontSize: 12.5, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</Typography><Typography sx={{ color, fontSize: 28, fontWeight: 800, mt: 0.5, lineHeight: 1 }}>{value}</Typography></Box>);
}

export function RefundDialog({ tx, onClose, onDone }) {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const refund = async () => {
    setBusy(true); setError(null);
    try {
      await api(`/api/admin/payments/${tx.id}/refund`, { method: 'POST', body: JSON.stringify({ amount_cents: amount ? Math.round(Number(amount) * 100) : null }) });
      onDone();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={Boolean(tx)} onClose={onClose} PaperProps={dialogPaper} data-testid="refund-dialog">
      <DialogTitle sx={{ color: '#fff', fontWeight: 700 }}>Rimborsa pagamento</DialogTitle>
      {tx && (
        <DialogContent>
          <Typography sx={{ color: 'grey.400', fontSize: 14, mb: 2 }}>{tx.user_email} · {tx.plan_name} · {euro(tx.amount_cents, tx.currency)} via {tx.provider === 'stripe' ? 'Stripe' : tx.provider === 'crypto' ? 'Crypto' : 'PayPal'}. Il rimborso viene eseguito sul provider; se il Premium dell'utente deriva da questo pagamento verrà revocato.</Typography>
          <TextField fullWidth label="Importo parziale in € (vuoto = totale)" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} inputProps={{ 'data-testid': 'refund-amount-input', step: '0.01', min: 0.5 }} sx={fieldSx} />
          {error && <Alert severity="error" sx={{ mt: 2 }} data-testid="refund-error">{error}</Alert>}
        </DialogContent>
      )}
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: 'grey.400', textTransform: 'none' }}>Annulla</Button>
        <Button variant="contained" disabled={busy} onClick={refund} data-testid="refund-confirm" sx={redBtn}>{busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Conferma rimborso'}</Button>
      </DialogActions>
    </Dialog>
  );
}

export function PaymentsTable({ items, onRefund, onCryptoManualVerify, compact = false }) {
  return (
    <Box component="table" sx={tableSx} data-testid="payments-table">
      <thead><tr><th>Data</th>{!compact && <th>Utente</th>}<th>Piano</th><th>Importo</th><th>Provider</th><th>Stato</th><th>Riferimento</th><th style={{ textAlign: 'right' }}>Azioni</th></tr></thead>
      <tbody>
        {items.map((t) => (
          <tr key={t.id} data-testid={`payment-row-${t.id}`}>
            <td><Typography sx={{ fontSize: 13, color: 'grey.300' }}>{fmt(t.created_at)}</Typography></td>
            {!compact && <td><Typography sx={{ fontSize: 13.5 }}>{t.user_email}</Typography></td>}
            <td>{t.plan_name}</td>
            <td><Typography sx={{ fontWeight: 700 }}>{euro(t.amount_cents, t.currency)}</Typography></td>
            <td><Chip size="small" label={t.provider === 'stripe' ? 'Stripe' : t.provider === 'crypto' ? `Crypto${t.crypto_currency ? ' ' + t.crypto_currency : ''}` : 'PayPal'} sx={{ bgcolor: t.provider === 'stripe' ? 'rgba(99,91,255,0.2)' : t.provider === 'crypto' ? 'rgba(247,147,26,0.28)' : 'rgba(0,112,186,0.25)', color: '#fff', fontWeight: 600 }} /></td>
            <td><Chip size="small" label={STATUS_IT[t.status] || t.status} data-testid={`payment-status-${t.id}`} sx={{ bgcolor: 'rgba(255,255,255,0.06)', color: STATUS_COLOR[t.status] || '#fff', fontWeight: 600 }} /></td>
            <td><Typography sx={{ fontSize: 11.5, color: 'grey.500', fontFamily: 'monospace' }}>{t.provider_payment_id || t.session_id || t.order_id || t.id.slice(0, 8)}</Typography>{t.refund_id && <Typography sx={{ fontSize: 11, color: '#ff8a93' }}>Rimborso {t.refund_id}</Typography>}</td>
            <td style={{ textAlign: 'right' }}>{t.provider === 'crypto' && ['pending','underpaid','invalid','expired'].includes(t.status) && onCryptoManualVerify && <Button size="small" onClick={() => onCryptoManualVerify(t)} data-testid={`crypto-manual-verify-${t.id}`} sx={{ color: '#4ade80', textTransform: 'none' }}>Verifica manuale</Button>}{t.status === 'paid' && t.provider !== 'crypto' && <Button size="small" startIcon={<ReplayIcon />} onClick={() => onRefund(t)} data-testid={`payment-refund-${t.id}`} sx={{ color: '#fbbf24', textTransform: 'none' }}>Rimborsa</Button>}</td>
          </tr>
        ))}
      </tbody>
    </Box>
  );
}

const EMPTY_CRYPTO = { enabled: false, payment_url: '', network: 'Solana', currency: 'USDC', address: '', instructions: '', cluster: 'devnet' };

/**
 * Pagamento in criptovalute gestito dall'admin (superadmin / admin completo):
 * link suo, rete, valuta, indirizzo PUBBLICO e istruzioni. I soldi vanno
 * diretti a quel link; qui non si inseriscono mai chiave privata o seed.
 * Se disattivo o senza link, l'opzione Crypto non compare sul Premium.
 */
export function CryptoSettingsCard({ onSnack }) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    api('/api/admin/crypto-payment')
      .then((d) => setForm({ ...EMPTY_CRYPTO, ...d }))
      .catch((e) => { if (e.status === 403) setDenied(true); else setError(e.message); setForm(EMPTY_CRYPTO); });
  }, []);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const saved = await api('/api/admin/crypto-payment', { method: 'PUT', body: JSON.stringify(form) });
      setForm({ ...EMPTY_CRYPTO, ...saved });
      onSnack?.({ severity: 'success', message: saved.enabled ? 'Pagamento crypto attivo sul Premium' : 'Impostazioni crypto salvate (opzione non attiva)' });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Box sx={{ ...cardSx, p: 2.5, mb: 3 }} data-testid="admin-crypto-settings">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, flexWrap: 'wrap' }}>
        <CurrencyBitcoinIcon sx={{ color: '#f7931a' }} />
        <Typography sx={{ color: '#fff', fontSize: 17, fontWeight: 800 }}>Pagamento in criptovalute</Typography>
        {form && <Chip size="small" label={form.enabled ? 'Attivo sul Premium' : 'Non attivo'}
          sx={{ bgcolor: form.enabled ? 'rgba(74,222,128,.18)' : 'rgba(255,255,255,.08)', color: form.enabled ? '#4ade80' : 'grey.400', fontWeight: 700 }} />}
      </Box>
      <Typography sx={{ color: 'grey.500', fontSize: 13.5, mt: 1, mb: 2, maxWidth: 860 }}>
        Per Phantom/Solana Pay basta il tuo indirizzo pubblico: il link HTTPS è facoltativo e resta per compatibilità.
        USDC Solana viene verificata automaticamente on-chain; Devnet è collaudo senza denaro reale e non attiva Premium.
        Mainnet resta bloccata lato server finché requisiti fiscali, professionali e diritti non sono verificati. Inserisci solo dati pubblici:
        <strong style={{ color: '#ffb3b9' }}> mai chiave privata o seed phrase</strong>.
      </Typography>
      {denied ? (
        <Alert severity="warning" data-testid="admin-crypto-denied">Solo superadmin e amministratore completo possono impostare il pagamento crypto.</Alert>
      ) : !form ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress sx={{ color: '#f7931a' }} /></Box>
      ) : (
        <>
          <FormControlLabel
            control={<Switch checked={Boolean(form.enabled)} onChange={set('enabled')} inputProps={{ 'data-testid': 'admin-crypto-enabled' }} />}
            label="Mostra l'opzione Crypto nel checkout Premium"
            sx={{ color: '#fff', mb: 2 }} />
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr 1fr' } }}>
            <TextField label="Link di pagamento crypto HTTPS (facoltativo)" placeholder="https://…" value={form.payment_url}
              onChange={set('payment_url')} inputProps={{ 'data-testid': 'admin-crypto-url' }} sx={fieldSx} />
            <TextField label="Rete" placeholder="Solana" value={form.network}
              onChange={set('network')} inputProps={{ 'data-testid': 'admin-crypto-network' }} sx={fieldSx} />
            <TextField label="Valuta" placeholder="USDC" value={form.currency}
              onChange={set('currency')} inputProps={{ 'data-testid': 'admin-crypto-currency' }} sx={fieldSx} />
          </Box>
          <TextField select fullWidth label="Ambiente Solana" value={form.cluster || 'devnet'} onChange={set('cluster')}
            inputProps={{ 'data-testid': 'admin-crypto-cluster' }} sx={{ ...fieldSx, mt: 2 }}>
            <MenuItem value="devnet">Devnet — collaudo, nessun denaro reale</MenuItem>
            <MenuItem value="mainnet-beta">Mainnet — bloccata finché il flag server non è attivo</MenuItem>
          </TextField>
          {(form.cluster === 'mainnet-beta' && !form.mainnet_enabled) && <Alert severity="warning" sx={{ mt: 2 }} data-testid="admin-crypto-mainnet-blocked">Incassi reali mainnet disabilitati lato server: puoi salvare il wallet, ma il checkout reale resta bloccato.</Alert>}
          <TextField fullWidth label="Indirizzo pubblico Phantom / wallet"  placeholder="Solo l'indirizzo pubblico, senza spazi"
            value={form.address} onChange={set('address')} inputProps={{ 'data-testid': 'admin-crypto-address' }}
            sx={{ ...fieldSx, mt: 2 }} />
          <TextField fullWidth multiline minRows={2} label="Istruzioni per chi paga (facoltative)"
            placeholder="Es. Indica il riferimento nella nota e scrivici dopo il pagamento."
            value={form.instructions} onChange={set('instructions')} inputProps={{ 'data-testid': 'admin-crypto-instructions' }}
            sx={{ ...fieldSx, mt: 2 }} />
          {error && <Alert severity="error" sx={{ mt: 2 }} data-testid="admin-crypto-error">{error}</Alert>}
          <Box sx={{ display: 'flex', gap: 2, mt: 2.5, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button variant="contained" disabled={busy} onClick={save} data-testid="admin-crypto-save" sx={redBtn}>
              {busy ? <CircularProgress size={18} sx={{ color: '#111' }} /> : 'Salva impostazioni crypto'}
            </Button>
            {form.payment_url?.startsWith('https://') && (
              <Button component="a" href={form.payment_url} target="_blank" rel="noopener noreferrer"
                data-testid="admin-crypto-open-link" sx={{ color: '#f7931a', textTransform: 'none' }}>Apri il tuo link</Button>
            )}
          </Box>
        </>
      )}
    </Box>
  );
}


const PaymentsPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [refundTx, setRefundTx] = useState(null);
  const [snack, setSnack] = useState<any>(null);
  const load = () => api(`/api/admin/payments?status=${status}&q=${encodeURIComponent(q)}`).then(setData).catch(() => {});
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [status, q]);

  return (
    <Box data-testid="admin-payments-page">
      <Typography sx={{ color: '#fff', fontSize: 22, fontWeight: 800, mb: 0.5 }}>Pagamenti</Typography>
      <Typography sx={{ color: 'grey.500', fontSize: 13.5, mb: 3 }}>Transazioni Stripe, PayPal e Crypto: nessun dato di carta o chiave privata viene salvato. Link e impostazioni crypto sono nella sezione <strong style={{ color: '#f7931a' }}>Criptovalute</strong>.</Typography>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}>
        <Stat label="Incasso" value={euro(data?.stats?.revenue_cents)} color="#4ade80" testId="payments-stat-revenue" />
        <Stat label="Pagati" value={data?.stats?.paid ?? '—'} testId="payments-stat-paid" />
        <Stat label="Rimborsati" value={data?.stats?.refunded ?? '—'} color="#ff8a93" testId="payments-stat-refunded" />
        <Stat label="In attesa" value={data?.stats?.pending ?? '—'} color="#fbbf24" testId="payments-stat-pending" />
      </Box>
      <Box sx={{ ...cardSx, p: 2.5 }}>
        <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <TextField size="small" placeholder="Cerca per email o ID" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ 'data-testid': 'payments-search-input' }} sx={{ ...fieldSx, minWidth: 280 }} />
          <TextField size="small" select value={status} onChange={(e) => setStatus(e.target.value)} inputProps={{ 'data-testid': 'payments-status-filter' }} sx={{ ...fieldSx, minWidth: 180 }}>
            <MenuItem value="">Tutti gli stati</MenuItem>{Object.entries(STATUS_IT).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
          </TextField>
        </Box>
        {!data ? <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress sx={{ color: '#e50914' }} /></Box>
          : data.items.length === 0 ? <Typography sx={{ color: 'grey.500', textAlign: 'center', py: 4 }} data-testid="payments-empty">Nessuna transazione</Typography>
          : <Box sx={{ overflowX: 'auto' }}><PaymentsTable items={data.items} onRefund={setRefundTx} /></Box>}
      </Box>
      <RefundDialog tx={refundTx} onClose={() => setRefundTx(null)} onDone={() => { setRefundTx(null); setSnack({ severity: 'success', message: 'Rimborso eseguito' }); load(); }} />
      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {snack && <Alert severity={snack.severity} variant="filled" onClose={() => setSnack(null)} data-testid="payments-snackbar">{snack.message}</Alert>}
      </Snackbar>
    </Box>
  );
};

export default PaymentsPage;
