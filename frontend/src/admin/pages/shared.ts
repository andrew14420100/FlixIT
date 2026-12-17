// @ts-nocheck
export const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('user_token')}`, 'Content-Type': 'application/json' });
// Token condivisi admin/studio: stesso linguaggio del sito (dark, vetro, pillole, rosso).
export const cardSx = {
  background: 'linear-gradient(160deg, rgba(255,255,255,.045), transparent 46%), #141418',
  border: '1px solid rgba(255,255,255,.1)', borderRadius: '24px',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,.09), 0 24px 60px rgba(0,0,0,.45)',
};
export const dialogPaper = { sx: {
  background: 'radial-gradient(520px 240px at 50% 0%, rgba(229,9,20,.15), transparent 72%), linear-gradient(165deg, rgba(255,255,255,.05), transparent 48%), #141418',
  border: '1px solid rgba(255,255,255,.2)', borderRadius: '28px',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 44px 110px rgba(0,0,0,.7), 0 10px 34px rgba(229,9,20,.32)',
  minWidth: { xs: 320, sm: 420 },
} };
export const fieldSx = { '& .DgOutlinedInput-root': { bgcolor: 'rgba(255,255,255,.055)', borderRadius: '16px' } };
// Azione principale: pillola bianca come sul sito (il nome storico resta per compatibilità).
export const redBtn = {
  background: 'linear-gradient(180deg,#fff,#e9e9ee)', color: '#09090c', textTransform: 'none',
  borderRadius: '999px', fontWeight: 720, boxShadow: '0 8px 24px rgba(0,0,0,.38), inset 0 -2px 5px rgba(0,0,0,.08)',
  '&:hover': { background: '#fff', boxShadow: '0 10px 30px rgba(229,9,20,.28), inset 0 -2px 5px rgba(0,0,0,.08)' },
  '&.Mui-disabled': { background: 'rgba(255,255,255,.14)', color: 'rgba(255,255,255,.45)', boxShadow: 'none' },
};
export const ghostBtn = {
  borderColor: 'rgba(255,255,255,.2)', color: '#fff', textTransform: 'none', borderRadius: '999px',
  bgcolor: 'rgba(255,255,255,.07)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.14)',
  '&:hover': { bgcolor: 'rgba(255,255,255,.12)', borderColor: 'rgba(255,255,255,.34)' },
};
export const tableSx = {
  width: '100%', borderCollapse: 'separate', borderSpacing: '0 6px',
  '& th': { textAlign: 'left', color: 'rgba(255,255,255,.45)', fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', px: 1.5, pb: 0.5 },
  '& td': { px: 1.5, py: 1.2, bgcolor: 'rgba(255,255,255,.03)', color: '#fff', fontSize: 14, transition: 'background-color .18s ease', '&:first-of-type': { borderRadius: '14px 0 0 14px' }, '&:last-of-type': { borderRadius: '0 14px 14px 0' } },
  '& tbody tr:hover td': { bgcolor: 'rgba(229,9,20,.07)' },
};
export const fmt = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');
export const euro = (cents, cur = 'EUR') => ((cents || 0) / 100).toLocaleString('it-IT', { style: 'currency', currency: cur });
export const STATUS_IT = { paid: 'Pagato', pending: 'In attesa', refunded: 'Rimborsato', failed: 'Fallito', expired: 'Scaduto', paid_test: 'Collaudo Devnet', underpaid: 'Insufficiente', invalid: 'Non valido', duplicate: 'Duplicato', blocked_mainnet: 'Mainnet bloccata' };
export const STATUS_COLOR = { paid: '#4ade80', pending: '#fbbf24', refunded: '#e9e9ee', failed: '#ff5a63', expired: '#9ca3af' };

export async function api(url, options = {}) {
  const res = await fetch(url, { headers: authHeaders(), ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    const message = typeof d === 'string' ? d : d?.message || (res.status === 429 ? 'Troppi tentativi, riprova tra 15 minuti' : 'Operazione fallita');
    throw Object.assign(new Error(message), { status: res.status, code: typeof d === 'object' ? d?.code : undefined });
  }
  return data;
}
