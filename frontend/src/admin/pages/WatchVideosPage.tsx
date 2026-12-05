// @ts-nocheck
/**
 * «Video Guarda»: collega i titoli del catalogo a video YouTube. Con un video attivo la scheda
 * mostra «Guarda» e il video parte nel player ufficiale di YouTube.
 * Pensata per decine di migliaia di righe: importazione da CSV, ricerca, filtri e pagine da 50.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { adminAPI } from "../services/api";

async function req(path: string, options: RequestInit = {}) {
  const token = adminAPI.getToken();
  const res = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : data?.detail?.message || "Operazione non riuscita");
  return data;
}

const card = { p: 3, mb: 3, bgcolor: "rgba(20,20,20,0.8)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 3 };
const EXAMPLE = "tipo,tmdb_id,youtube,stagione,episodio,titolo\nmovie,603,https://youtu.be/XXXXXXXXXXX,,,Matrix\ntv,1396,XXXXXXXXXXX,1,1,Breaking Bad 1x01";
const CHECK_COLOR = { ok: "#7ee89c", "non incorporabile": "#ffb4b9", "non trovato": "#ffb4b9", "non verificato": "#fbbf24" };
const n = (v) => Number(v || 0).toLocaleString("it-IT");

function ImportPanel({ onDone }) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const input = useRef(null);

  const pick = async (file) => {
    if (!file) return;
    if (file.size > 12_000_000) { setError("Il file supera 12 MB: dividilo in più parti."); return; }
    setFileName(file.name);
    setText(await file.text());
    setReport(null);
    setError("");
  };

  const send = async () => {
    setBusy(true); setError(""); setReport(null);
    try {
      const result = await req("/api/admin/watch-videos/import", { method: "POST", body: JSON.stringify({ csv: text }) });
      setReport(result);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = text ? text.split(/\r?\n/).filter((l) => l.trim()).length : 0;
  return (
    <Paper elevation={0} sx={card}>
      <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 0.5 }}>Importa da CSV</Typography>
      <Typography sx={{ color: "grey.400", fontSize: 14, mb: 2 }}>
        Una riga per film o per episodio: <b>tipo</b> (movie o tv), <b>tmdb_id</b>, <b>youtube</b> (link o ID), <b>stagione</b> ed <b>episodio</b> solo per le serie, <b>titolo</b> facoltativo.
        Fino a 100.000 righe per file. Reimportare un titolo ne aggiorna il video, senza doppioni.
      </Typography>
      <Box component="pre" sx={{ m: 0, mb: 2, p: 1.5, borderRadius: 2, bgcolor: "rgba(255,255,255,0.04)", color: "grey.300", fontSize: 12.5, overflowX: "auto" }}>{EXAMPLE}</Box>
      <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="watch-videos-file" />
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
        <Button variant="outlined" onClick={() => input.current?.click()} disabled={busy}>Scegli il file CSV</Button>
        {fileName ? <Typography sx={{ color: "grey.300", fontSize: 14 }}>{fileName} · {n(rows)} righe</Typography> : null}
        <Button variant="contained" onClick={send} disabled={!text || busy} data-testid="watch-videos-import">Importa</Button>
        {busy ? <CircularProgress size={22} sx={{ color: "#e50914" }} /> : null}
      </Box>
      {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
      {report ? (
        <Alert severity={report.invalid ? "warning" : "success"} sx={{ mt: 2 }} data-testid="watch-videos-report">
          {n(report.valid)} righe valide: {n(report.created)} nuove, {n(report.updated)} aggiornate, {n(report.unchanged)} già uguali
          {report.duplicates ? `, ${n(report.duplicates)} ripetute (vale l'ultima)` : ""}.
          {report.invalid ? ` ${n(report.invalid)} scartate.` : ""}
          {report.errors?.length ? (
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5, maxHeight: 160, overflowY: "auto" }}>
              {report.errors.map((e) => <li key={e.line}>Riga {e.line}: {e.reason}</li>)}
            </Box>
          ) : null}
        </Alert>
      ) : null}
    </Paper>
  );
}

export default function WatchVideosPage() {
  const [filters, setFilters] = useState({ q: "", media_type: "", status: "" });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), q: query, media_type: filters.media_type, status: filters.status });
    try {
      setData(await req("/api/admin/watch-videos?" + params.toString()));
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  }, [page, query, filters.media_type, filters.status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = window.setTimeout(() => { setPage(1); setQuery(filters.q.trim()); }, 350);
    return () => window.clearTimeout(t);
  }, [filters.q]);

  const act = async (key, fn, ok) => {
    setBusy(key); setMessage(null);
    try {
      await fn();
      if (ok) setMessage({ type: "success", text: ok });
      await load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setBusy("");
    }
  };

  const exportCsv = async () => {
    const token = adminAPI.getToken();
    const res = await fetch("/api/admin/watch-videos/export.csv", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { setMessage({ type: "error", text: "Esportazione non riuscita" }); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = "video-guarda.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const items = data?.items || [];
  const label = (row) => row.media_type === "tv" ? `Serie ${row.tmdb_id} · S${row.season}E${row.episode}` : `Film ${row.tmdb_id}`;

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, color: "#fff", mb: 0.5 }}>Video Guarda</Typography>
      <Typography sx={{ color: "grey.400", fontSize: 14.5, mb: 3, maxWidth: 820 }}>
        Collega film ed episodi a un video YouTube: sulla scheda compare «Guarda» e il video parte nel player di YouTube.
        Funziona solo con video che YouTube permette di incorporare.
      </Typography>

      {message ? <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>{message.text}</Alert> : null}

      <ImportPanel onDone={() => { setPage(1); load(); }} />

      <Paper elevation={0} sx={card}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 1, mb: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff" }}>Video collegati</Typography>
          <Typography sx={{ color: "grey.400", fontSize: 14 }}>
            {data ? `${n(data.summary.all)} in totale · ${n(data.summary.enabled)} attivi` : ""}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", mb: 2 }}>
          <TextField size="small" label="Cerca per ID TMDB, link YouTube o titolo" value={filters.q} sx={{ minWidth: 300, flex: 1 }}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })} inputProps={{ "data-testid": "watch-videos-search" }} />
          <Select size="small" value={filters.media_type} displayEmpty onChange={(e) => { setPage(1); setFilters({ ...filters, media_type: e.target.value }); }}>
            <MenuItem value="">Film e serie</MenuItem>
            <MenuItem value="movie">Solo film</MenuItem>
            <MenuItem value="tv">Solo serie</MenuItem>
          </Select>
          <Select size="small" value={filters.status} displayEmpty onChange={(e) => { setPage(1); setFilters({ ...filters, status: e.target.value }); }}>
            <MenuItem value="">Tutti</MenuItem>
            <MenuItem value="enabled">Attivi</MenuItem>
            <MenuItem value="disabled">Disattivati</MenuItem>
            <MenuItem value="problem">Con problemi su YouTube</MenuItem>
          </Select>
          <Button variant="outlined" disabled={!items.length || !!busy}
            onClick={() => act("check", () => req("/api/admin/watch-videos/check", { method: "POST", body: JSON.stringify({ ids: items.map((r) => r.id) }) }), "Verifica su YouTube completata per questa pagina.")}>
            Verifica questa pagina su YouTube
          </Button>
          <Button variant="outlined" onClick={exportCsv}>Esporta CSV</Button>
          {busy ? <CircularProgress size={22} sx={{ color: "#e50914", alignSelf: "center" }} /> : null}
        </Box>

        {!data ? <CircularProgress size={22} sx={{ color: "#e50914" }} /> : !items.length ? (
          <Typography sx={{ color: "grey.400", fontSize: 14, py: 2 }}>
            {query || filters.media_type || filters.status ? "Nessun video con questi filtri." : "Nessun video collegato: importa un CSV per iniziare."}
          </Typography>
        ) : (
          <Box component="table" sx={{ width: "100%", borderCollapse: "separate", borderSpacing: "0 6px",
            "& th": { textAlign: "left", color: "grey.500", fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", px: 1.5, pb: 0.5 },
            "& td": { px: 1.5, py: 1, bgcolor: "rgba(255,255,255,0.025)", color: "#fff", fontSize: 14 },
            "& td:first-of-type": { borderRadius: "12px 0 0 12px" }, "& td:last-of-type": { borderRadius: "0 12px 12px 0" } }}>
            <thead><tr><th>Titolo</th><th>Video</th><th>YouTube</th><th>Attivo</th><th /></tr></thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} data-testid="watch-videos-row">
                  <td>
                    <Box sx={{ fontWeight: 600 }}>{row.title || label(row)}</Box>
                    {row.title ? <Box sx={{ color: "grey.500", fontSize: 12.5 }}>{label(row)}</Box> : null}
                  </td>
                  <td>
                    <Box component="a" href={`https://www.youtube.com/watch?v=${row.youtube_id}`} target="_blank" rel="noreferrer noopener"
                      sx={{ color: "grey.200", textDecoration: "none", fontFamily: "monospace", display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                      {row.youtube_id} <OpenInNewRoundedIcon sx={{ fontSize: 15 }} />
                    </Box>
                  </td>
                  <td><Box component="span" sx={{ color: CHECK_COLOR[row.check] || "grey.500", fontSize: 13 }}>{row.check || "da verificare"}</Box></td>
                  <td>
                    <Switch size="small" checked={!!row.enabled} disabled={!!busy}
                      onChange={(e) => act("t" + row.id, () => req(`/api/admin/watch-videos/${row.id}`, { method: "PATCH", body: JSON.stringify({ enabled: e.target.checked }) }))} />
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Tooltip title="Elimina">
                      <span>
                        <IconButton size="small" disabled={!!busy} aria-label="Elimina"
                          onClick={() => window.confirm("Eliminare questo collegamento? «Guarda» sparirà dal titolo.") && act("d" + row.id, () => req(`/api/admin/watch-videos/${row.id}`, { method: "DELETE" }), "Collegamento eliminato.")}>
                          <DeleteOutlineRoundedIcon fontSize="small" sx={{ color: "grey.400" }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        )}

        {data && data.pages > 1 ? (
          <Box sx={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 1.5, mt: 2 }}>
            <Button size="small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Precedente</Button>
            <Typography sx={{ color: "grey.400", fontSize: 14 }}>Pagina {n(page)} di {n(data.pages)}</Typography>
            <Button size="small" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Successiva</Button>
          </Box>
        ) : null}
      </Paper>
    </Box>
  );
}
