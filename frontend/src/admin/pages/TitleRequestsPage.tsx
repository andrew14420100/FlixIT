// @ts-nocheck
/**
 * Admin «Richieste titoli»: elenco con ricerca/filtri/conteggi, dettaglio con
 * cambio stato, nota interna, nota pubblica (visibile all'utente) ed elimina.
 * Contratto: GET/PATCH/DELETE /api/admin/title-requests[/{id}].
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import SearchIcon from '@mui/icons-material/Search';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import PlaylistAddRoundedIcon from '@mui/icons-material/PlaylistAddRounded';
import { api, cardSx, dialogPaper, fieldSx, fmt, ghostBtn, redBtn } from './shared';
import { TITLE_REQUEST_STATUSES, mediaTypeLabel, posterUrl, statusMeta } from 'src/utils/titleRequests';

const TYPE_FILTERS = [
  { key: 'all', label: 'Tutti i tipi' },
  { key: 'movie', label: 'Film' },
  { key: 'tv', label: 'Serie TV' },
];

const chipSx = (on, color) => ({
  px: 1.4, py: 0.7, borderRadius: 999, cursor: 'pointer', fontSize: 12.5, fontWeight: 650,
  fontFamily: "'Inter', sans-serif", display: 'inline-flex', gap: 0.6, alignItems: 'center',
  border: `1px solid ${on ? (color || 'rgba(229,9,20,0.7)') : 'rgba(255,255,255,0.12)'}`,
  bgcolor: on ? 'rgba(229,9,20,0.15)' : 'rgba(255,255,255,0.03)', color: '#fff',
  transition: 'background-color .18s ease,border-color .18s ease',
  '&:hover': { bgcolor: on ? 'rgba(229,9,20,0.22)' : 'rgba(255,255,255,0.08)' },
});

function StatusBadge({ status }) {
  const meta = statusMeta(status);
  return (
    <Box component="span" sx={{
      flex: 'none', px: 1.1, py: 0.35, borderRadius: 999, fontSize: 11.5, fontWeight: 800,
      color: meta.color, border: `1px solid ${meta.color}88`, bgcolor: `${meta.color}1f`, whiteSpace: 'nowrap',
    }}>{meta.label}</Box>
  );
}

function Poster({ item, large }) {
  const [failed, setFailed] = useState(false);
  const src = posterUrl(item?.poster_path, large ? 'w185' : 'w154');
  const initials = String(item?.title || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <Box aria-hidden="true" sx={{
      flex: 'none', width: large ? 84 : 44, height: large ? 126 : 66, borderRadius: large ? '16px' : '10px',
      overflow: 'hidden', display: 'grid', placeItems: 'center', fontWeight: 800, color: 'rgba(255,255,255,.75)',
      background: 'linear-gradient(145deg,rgba(229,9,20,.35),#26202f 60%,#17171d)',
    }}>
      {src && !failed
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        : initials}
    </Box>
  );
}

const requesterOf = (item) => item?.username || item?.user_email || item?.email || '';

export default function TitleRequestsPage() {
  const [status, setStatus] = useState('all');
  const [mediaType, setMediaType] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [data, setData] = useState(null); // {items, counts}
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null); // {status, admin_note, public_note}
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');
  const loadSeq = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const qs = new URLSearchParams();
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (status !== 'all') qs.set('status', status);
    if (mediaType !== 'all') qs.set('media_type', mediaType);
    try {
      const result = await api(`/api/admin/title-requests${qs.toString() ? `?${qs}` : ''}`);
      if (loadSeq.current !== seq) return;
      setData({ items: Array.isArray(result?.items) ? result.items : [], counts: result?.counts || {} });
      setError('');
    } catch (err) {
      if (loadSeq.current !== seq) return;
      setError(err?.message || 'Non riesco a caricare le richieste.');
      setData((prev) => prev ?? { items: [], counts: {} });
    }
  }, [debouncedSearch, status, mediaType]);

  useEffect(() => { load(); }, [load]);

  const items = data?.items || [];
  const counts = data?.counts || {};
  const total = useMemo(() => {
    if (Number.isFinite(Number(counts.total))) return Number(counts.total);
    return TITLE_REQUEST_STATUSES.reduce((sum, s) => sum + Number(counts[s.key] || 0), 0);
  }, [counts]);
  const selected = items.find((item) => String(item.id) === String(selectedId)) || null;

  const openDetail = (item) => {
    setSelectedId(item.id);
    setDraft({
      status: item.status || 'pending',
      admin_note: item.admin_note || '',
      public_note: item.public_note || '',
    });
    setNotice('');
  };

  const notifyBadge = () => window.dispatchEvent(new CustomEvent('flixit-title-requests-changed'));

  const save = async () => {
    if (!selected || !draft) return;
    setSaving(true);
    setNotice('');
    try {
      const result = await api(`/api/admin/title-requests/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: draft.status,
          admin_note: draft.admin_note.trim(),
          public_note: draft.public_note.trim(),
        }),
      });
      const updated = result?.item || result;
      if (updated?.id) {
        setData((prev) => prev && ({
          ...prev,
          items: prev.items.map((item) => (String(item.id) === String(updated.id) ? { ...item, ...updated } : item)),
        }));
      }
      setNotice('Richiesta aggiornata.');
      notifyBadge();
      load();
    } catch (err) {
      setNotice(err?.message || 'Salvataggio non riuscito.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    setDeleting(true);
    try {
      await api(`/api/admin/title-requests/${selected.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      setSelectedId(null);
      setDraft(null);
      notifyBadge();
      load();
    } catch (err) {
      setConfirmDelete(false);
      setNotice(err?.message || 'Eliminazione non riuscita.');
    } finally {
      setDeleting(false);
    }
  };

  const dirty = Boolean(selected && draft && (
    draft.status !== (selected.status || 'pending') ||
    draft.admin_note !== (selected.admin_note || '') ||
    draft.public_note !== (selected.public_note || '')
  ));

  return (
    <Box data-testid="admin-title-requests-page" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,1fr) 420px' }, gap: 2.5, alignItems: 'start' }}>
      <Box sx={{ ...cardSx, p: { xs: 2, sm: 2.5 }, display: 'flex', flexDirection: 'column', gap: 1.6 }}>
        <Box>
          <Typography sx={{ fontSize: 18, fontWeight: 800 }}>Richieste titoli</Typography>
          <Typography sx={{ fontSize: 13.5, color: 'rgba(255,255,255,.62)', mt: 0.3 }}>
            I film e le serie chiesti dagli utenti: accettali, segnala quando sono in lavorazione o aggiunti.
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap' }} data-testid="title-requests-counts">
          <Box component="button" type="button" onClick={() => setStatus('all')} data-testid="title-requests-filter-all" sx={chipSx(status === 'all')}>
            Tutte <Box component="span" sx={{ color: status === 'all' ? '#ff5a63' : 'grey.500' }}>{total}</Box>
          </Box>
          {TITLE_REQUEST_STATUSES.map((s) => (
            <Box key={s.key} component="button" type="button" onClick={() => setStatus(s.key)}
              data-testid={`title-requests-filter-${s.key}`} sx={chipSx(status === s.key, `${s.color}aa`)}>
              {s.label} <Box component="span" sx={{ color: status === s.key ? s.color : 'grey.500' }}>{Number(counts[s.key] || 0)}</Box>
            </Box>
          ))}
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField
            size="small" placeholder="Cerca titolo o utente" value={search} onChange={(e) => setSearch(e.target.value)}
            inputProps={{ 'data-testid': 'title-requests-search' }} sx={{ ...fieldSx, flex: '1 1 220px' }}
            InputProps={{ startAdornment: <SearchIcon sx={{ color: 'grey.600', mr: 1, fontSize: 20 }} /> }}
          />
          <Box sx={{ display: 'inline-flex', gap: 0.6, flexWrap: 'wrap' }}>
            {TYPE_FILTERS.map((f) => (
              <Box key={f.key} component="button" type="button" onClick={() => setMediaType(f.key)}
                data-testid={`title-requests-type-${f.key}`} sx={chipSx(mediaType === f.key)}>{f.label}</Box>
            ))}
          </Box>
        </Box>

        {error ? (
          <Typography role="alert" sx={{ p: 1.6, borderRadius: '16px', fontSize: 14, color: '#fecdd3', bgcolor: 'rgba(229,9,20,.12)', border: '1px solid rgba(229,9,20,.5)' }}>
            {error}
          </Typography>
        ) : null}

        <Box data-testid="title-requests-list" sx={{ display: 'flex', flexDirection: 'column', gap: 0.9 }}>
          {!data ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}><CircularProgress size={28} sx={{ color: '#e50914' }} /></Box>
          ) : !items.length ? (
            <Box data-testid="title-requests-empty" sx={{ textAlign: 'center', py: 5, color: 'grey.500' }}>
              <PlaylistAddRoundedIcon sx={{ fontSize: 44, color: 'grey.700' }} />
              <Typography sx={{ fontSize: 14.5, mt: 1 }}>
                {debouncedSearch || status !== 'all' || mediaType !== 'all'
                  ? 'Nessuna richiesta con questi filtri.'
                  : 'Ancora nessuna richiesta: quando un utente chiede un titolo, compare qui.'}
              </Typography>
            </Box>
          ) : items.map((item) => {
            const on = String(item.id) === String(selectedId);
            const requester = requesterOf(item);
            const support = Number(item.support_count || 0);
            return (
              <Box key={item.id} component="button" type="button" onClick={() => openDetail(item)}
                data-testid={`title-request-row-${item.id}`} aria-current={on || undefined}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1.6, textAlign: 'left', p: 1.2, borderRadius: '18px',
                  border: `1px solid ${on ? 'rgba(229,9,20,0.65)' : 'rgba(255,255,255,0.08)'}`,
                  bgcolor: on ? 'rgba(229,9,20,0.1)' : 'rgba(255,255,255,0.025)', color: '#fff', cursor: 'pointer',
                  fontFamily: "'Inter', sans-serif", transition: 'background-color .18s ease,border-color .18s ease',
                  '&:hover': { bgcolor: on ? 'rgba(229,9,20,0.14)' : 'rgba(255,255,255,0.06)' },
                }}>
                <Poster item={item} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontWeight: 750, fontSize: 15 }}>{item.title}</Typography>
                  <Typography noWrap sx={{ fontSize: 12.5, color: 'rgba(255,255,255,.58)', mt: 0.2 }}>
                    {[item.year, mediaTypeLabel(item.media_type), requester, fmt(item.created_at)].filter(Boolean).join(' · ')}
                  </Typography>
                  {support > 1 ? (
                    <Typography sx={{ fontSize: 12, color: '#ff8f97', fontWeight: 650, mt: 0.2 }}>Richiesto da {support} persone</Typography>
                  ) : null}
                </Box>
                <StatusBadge status={item.status} />
              </Box>
            );
          })}
        </Box>
      </Box>

      <Box sx={{ ...cardSx, p: { xs: 2, sm: 2.5 }, position: { lg: 'sticky' }, top: { lg: 96 } }} data-testid="title-request-detail">
        {!selected || !draft ? (
          <Box sx={{ minHeight: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'grey.600', gap: 1, textAlign: 'center' }}>
            <PlaylistAddRoundedIcon sx={{ fontSize: 48, color: 'grey.700' }} />
            <Typography sx={{ fontSize: 15 }}>Seleziona una richiesta per gestirla</Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8 }}>
            <Box sx={{ display: 'flex', gap: 1.8, alignItems: 'flex-start' }}>
              <Poster item={selected} large />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 19, fontWeight: 850, lineHeight: 1.25 }}>{selected.title}</Typography>
                <Typography sx={{ fontSize: 13, color: 'rgba(255,255,255,.6)', mt: 0.5, lineHeight: 1.6 }}>
                  {[selected.year, mediaTypeLabel(selected.media_type), selected.tmdb_id ? `TMDB ${selected.tmdb_id}` : ''].filter(Boolean).join(' · ')}
                  <br />
                  {[requesterOf(selected), fmt(selected.created_at)].filter(Boolean).join(' · ')}
                  {Number(selected.support_count || 0) > 1 ? <><br />Richiesto da {selected.support_count} persone</> : null}
                </Typography>
                <Box sx={{ mt: 1 }}><StatusBadge status={selected.status} /></Box>
              </Box>
            </Box>

            {selected.note ? (
              <Box sx={{ p: 1.5, borderRadius: '16px', bgcolor: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.09)' }}>
                <Typography sx={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(255,255,255,.45)' }}>Nota dell'utente</Typography>
                <Typography sx={{ fontSize: 14, mt: 0.6, lineHeight: 1.55 }}>{selected.note}</Typography>
              </Box>
            ) : null}

            <Box>
              <Typography component="label" htmlFor="trq-admin-status" sx={{ display: 'block', fontSize: 12, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(255,255,255,.45)', mb: 0.8 }}>
                Stato
              </Typography>
              <Select
                id="trq-admin-status" fullWidth size="small" value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                data-testid="title-request-status-select"
                sx={{
                  borderRadius: '16px', bgcolor: 'rgba(255,255,255,.055)', color: '#fff', fontWeight: 650,
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,.14)' },
                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(229,9,20,.6)' },
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(229,9,20,.8)' },
                  '& .MuiSelect-icon': { color: 'rgba(255,255,255,.7)' },
                }}
                MenuProps={{ PaperProps: { sx: { bgcolor: '#1a1a20', color: '#fff', border: '1px solid rgba(255,255,255,.14)', borderRadius: '18px', mt: 0.6, '& .MuiMenuItem-root': { borderRadius: '12px', mx: 0.6, fontWeight: 600 }, '& .Mui-selected': { bgcolor: 'rgba(229,9,20,.18) !important' } } } }}
              >
                {TITLE_REQUEST_STATUSES.map((s) => (
                  <MenuItem key={s.key} value={s.key} data-testid={`title-request-status-${s.key}`}>
                    <Box component="span" sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: s.color, mr: 1.2, flex: 'none', boxShadow: `0 0 10px ${s.color}` }} />
                    {s.label}
                  </MenuItem>
                ))}
              </Select>
            </Box>

            <TextField
              label="Nota pubblica (la vede l'utente)" multiline minRows={2} fullWidth size="small"
              value={draft.public_note} onChange={(e) => setDraft({ ...draft, public_note: e.target.value })}
              placeholder="Es. In arrivo questa settimana in 4K"
              inputProps={{ 'data-testid': 'title-request-public-note', maxLength: 500 }} sx={fieldSx}
            />
            <TextField
              label="Nota interna (solo admin)" multiline minRows={2} fullWidth size="small"
              value={draft.admin_note} onChange={(e) => setDraft({ ...draft, admin_note: e.target.value })}
              placeholder="Es. Master già su Bunny, da collegare"
              inputProps={{ 'data-testid': 'title-request-admin-note', maxLength: 1000 }} sx={fieldSx}
            />

            {notice ? (
              <Typography role="status" data-testid="title-request-notice" sx={{ fontSize: 13.5, color: notice.includes('aggiornata') ? '#86efac' : '#fecdd3' }}>
                {notice}
              </Typography>
            ) : null}

            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button onClick={save} disabled={saving || !dirty} data-testid="title-request-save" sx={{ ...redBtn, px: 3, py: 1.1, flex: '1 1 160px' }}>
                {saving ? 'Salvataggio…' : 'Salva modifiche'}
              </Button>
              <Button onClick={() => setConfirmDelete(true)} disabled={saving || deleting} data-testid="title-request-delete"
                startIcon={<DeleteOutlineRoundedIcon />}
                sx={{ ...ghostBtn, px: 2.4, py: 1.1, color: '#ff8f97', borderColor: 'rgba(229,9,20,.45)', '&:hover': { bgcolor: 'rgba(229,9,20,.14)', borderColor: 'rgba(229,9,20,.7)' } }}>
                Elimina
              </Button>
            </Box>
            {selected.updated_at ? (
              <Typography sx={{ fontSize: 12, color: 'rgba(255,255,255,.4)' }}>Ultimo aggiornamento: {fmt(selected.updated_at)}</Typography>
            ) : null}
          </Box>
        )}
      </Box>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} PaperProps={dialogPaper} data-testid="title-request-delete-dialog">
        <DialogTitle sx={{ fontWeight: 800 }}>Eliminare la richiesta?</DialogTitle>
        <DialogContent>
          <Typography sx={{ color: 'rgba(255,255,255,.72)', lineHeight: 1.55 }}>
            «{selected?.title}» verrà rimossa dall'elenco e l'utente non la vedrà più tra le sue richieste.
            L'operazione non si può annullare.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ p: 2.2, gap: 1 }}>
          <Button onClick={() => setConfirmDelete(false)} sx={{ ...ghostBtn, px: 2.6 }}>Annulla</Button>
          <Button onClick={remove} disabled={deleting} data-testid="title-request-delete-confirm"
            sx={{ px: 2.6, borderRadius: '999px', textTransform: 'none', fontWeight: 750, color: '#fff', bgcolor: '#e50914', '&:hover': { bgcolor: '#c40812' }, '&.Mui-disabled': { bgcolor: 'rgba(229,9,20,.4)', color: 'rgba(255,255,255,.6)' } }}>
            {deleting ? 'Eliminazione…' : 'Sì, elimina'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
