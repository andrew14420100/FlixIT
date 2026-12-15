// @ts-nocheck
import React, { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import { Link } from "react-router-dom";
import TorrentSourcesPanel from "./TorrentSourcesPanel";
import BunnyUrlImportPanel from "./BunnyUrlImportPanel";
import EpisodeMarkersPanel from "./EpisodeMarkersPanel";

const API = "/api/admin/studio/v1";
async function api(path, init = {}) {
  const token = localStorage.getItem("admin_token");
  if (!token) throw new Error("Accedere come amministratore");
  const result = await fetch(API + path, {
    ...init, cache: "no-store", headers: { ...init.headers, Authorization: "Bearer " + token },
  });
  const data = await result.json().catch(() => ({}));
  if (!result.ok) throw new Error(typeof data.detail === "string" ? data.detail : "HTTP " + result.status);
  return data;
}
const formatSize = n => {
  const v = Number(n || 0);
  if (v >= 1024 ** 3) return (v / 1024 ** 3).toFixed(2) + " GB";
  if (v >= 1024 ** 2) return (v / 1024 ** 2).toFixed(1) + " MB";
  return Math.round(v / 1024) + " KB";
};
const formatTime = s => {
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 60) return Math.ceil(s) + " s";
  if (s < 3600) return Math.round(s / 60) + " min";
  return (s / 3600).toFixed(1) + " h";
};

// Stati del server (backend/studio_dashboard.py → job_status) e come li presentiamo.
export const JOB_STATES = {
  uploading: { label: "Caricamento in corso", color: "info" },
  interrupted: { label: "Caricamento interrotto", color: "warning" },
  queued: { label: "In coda per l'elaborazione", color: "default" },
  analyzing: { label: "Analisi del file", color: "info" },
  converting: { label: "Conversione in MP4", color: "info" },
  verifying: { label: "Verifica del risultato", color: "info" },
  ready: { label: "Pronto in archivio", color: "success" },
  failed: { label: "Errore di elaborazione", color: "error" },
};
const PROCESSING = new Set(["queued", "analyzing", "converting", "verifying"]);

export default function StudioPage() {
  const [torrentNotice, setTorrentNotice] = useState<{ message: string; severity: "success" | "error" } | null>(null);
  const input = useRef(null);
  const [selected, setSelected] = useState([]);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remote, setRemote] = useState({ items: [], free: 0, importer: true, persistent: true });
  const [progress, setProgress] = useState({});
  // Errore delle azioni (resta finché l'utente non agisce di nuovo) e del monitoraggio (si aggiorna da solo):
  // prima un aggiornamento automatico riuscito cancellava anche il messaggio di un'azione fallita.
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [drag, setDrag] = useState(false);
  const controllers = useRef(new Map());

  async function refresh() {
    try { setRemote(await api("/jobs")); setPollError(""); }
    catch (e) { setPollError("Stato del server non aggiornato: " + e.message); }
  }
  useEffect(() => {
    // Un solo aggiornamento alla volta: il successivo parte 5 s dopo la fine del precedente.
    let stopped = false;
    let timer = null;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState !== "hidden") await refresh();
      if (!stopped) timer = window.setTimeout(loop, 5000);
    };
    loop();
    return () => { stopped = true; window.clearTimeout(timer); controllers.current.forEach(c => c.abort()); };
  }, []);
  const key = f => f.name + "|" + f.size + "|" + f.lastModified;
  function add(files) {
    if (busy) return;
    const list = Array.from(files || []);
    const candidates = list.filter(f => /\.(mp4|mkv)$/i.test(f.name));
    if (candidates.length !== list.length) setError("Sono accettati soltanto file MP4 e MKV.");
    setSelected(old => [...new Map([...old, ...candidates].map(f => [key(f), f])).values()]);
  }
  const patch = (f, data) => setProgress(p => ({ ...p, [key(f)]: { ...p[key(f)], ...data } }));

  async function transfer(file) {
    const fingerprint = "flixit-studio:" + key(file);
    let id = localStorage.getItem(fingerprint);
    const controller = new AbortController();
    controllers.current.set(key(file), controller);
    patch(file, { state: "identifying", error: "", percent: 0 });
    try {
      let job = null;
      if (id) job = await api("/jobs/" + id).catch(() => null);
      if (job && (job.name !== file.name || job.size !== file.size)) job = null;
      if (!job) {
        // Il server riconosce da solo un caricamento interrotto dello stesso file (anche da un altro browser).
        job = await api("/start", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, size: file.size, authorized: true }) });
        id = job.id;
        localStorage.setItem(fingerprint, id);
      }
      patch(file, { jobId: id });
      if (job.state !== "uploading" && job.state !== "interrupted") {
        patch(file, { percent: 100, state: job.state, sent: file.size }); return;
      }
      let at = job.offset;
      const advertised = Number(job.chunk);
      const chunkSize = Number.isSafeInteger(advertised) && advertised > 0
        ? Math.min(advertised, 16 * 1024 ** 2) : 4 * 1024 ** 2;
      const startedAt = performance.now();
      const startedFrom = at;
      while (at < file.size) {
        const elapsed = (performance.now() - startedAt) / 1000;
        const speed = elapsed > 1 ? (at - startedFrom) / elapsed : 0;
        patch(file, { state: "uploading", percent: Math.floor(at * 100 / file.size), sent: at, speed,
                      eta: speed > 0 ? (file.size - at) / speed : NaN });
        const block = file.slice(at, Math.min(at + chunkSize, file.size));
        try {
          const response = await api("/jobs/" + id + "/chunk?at=" + at, {
            method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: block, signal: controller.signal,
          });
          at = response.offset;
        } catch (e) {
          if (controller.signal.aborted) throw e;
          // La risposta può essersi persa dopo una scrittura riuscita: si riparte dall'offset del server.
          const recovered = await api("/jobs/" + id).catch(() => null);
          if (recovered && recovered.offset > at) { at = recovered.offset; continue; }
          throw e;
        }
      }
      patch(file, { state: "finishing", percent: 100, sent: file.size, eta: 0 });
      const done = await api("/jobs/" + id + "/finish", { method: "POST" });
      patch(file, { state: done.state });
    } catch (e) {
      if (controller.signal.aborted) patch(file, { state: "cancelled", error: "" });
      else patch(file, { state: "interrupted", error: e.message });
    } finally {
      controllers.current.delete(key(file));
    }
  }

  async function uploadAll() {
    if (busy || !authorized || !selected.length) return;
    setBusy(true);
    setError("");
    const queue = [...selected];
    async function worker() { while (queue.length) await transfer(queue.shift()); }
    try { await Promise.all([worker(), worker()]); }
    finally { setBusy(false); refresh(); }
  }

  async function cancel(job) {
    // Annullamento possibile anche durante il trasferimento: si interrompe il blocco in corso e poi si elimina.
    for (const f of selected) {
      if (progress[key(f)]?.jobId === job.id) controllers.current.get(key(f))?.abort();
    }
    try {
      await api("/jobs/" + job.id, { method: "DELETE" });
      for (const k of Object.keys(localStorage)) if (k.startsWith("flixit-studio:") && localStorage.getItem(k) === job.id) localStorage.removeItem(k);
      setError("");
      refresh();
    } catch (e) { setError(e.message); }
  }

  const localLabel = p => ({
    identifying: "Identificazione del titolo",
    uploading: "Caricamento",
    finishing: "Chiusura del caricamento",
    cancelled: "Annullato",
    interrupted: "Caricamento interrotto: si può riprendere",
  }[p.state] || JOB_STATES[p.state]?.label || "Da caricare");

  return <Stack spacing={3}>
    <Box><Typography variant="overline" color="text.secondary">GESTIONE MULTIMEDIALE</Typography>
      <Typography variant="h4" fontWeight={800}>Studio</Typography>
      <Typography color="text.secondary">Caricamento multiplo MP4 e MKV · due file in parallelo · blocchi negoziati con il server · ripresa automatica dei blocchi già ricevuti</Typography>
    </Box>
    {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
    {pollError && <Alert severity="warning">{pollError}</Alert>}
    {!remote.persistent && <Alert severity="warning" data-testid="studio-ephemeral">
      Questo server non ha uno spazio permanente: un video caricato qui verrebbe cancellato al prossimo riavvio o
      aggiornamento, quindi il caricamento è disattivato. Serve un server con disco persistente (variabile STUDIO_DATA_DIR).
    </Alert>}
    {!remote.importer && <Alert severity="info" data-testid="studio-no-importer">
      L'importatore non è attivo: i caricamenti completati restano in coda finché non viene avviato (local-video/importer.py).
    </Alert>}
    <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
      {[["Spazio libero", formatSize(remote.free)], ["In elaborazione", remote.items.filter(j => PROCESSING.has(j.state)).length], ["Pronti in archivio", remote.items.filter(j => j.state === "ready").length], ["Con errori", remote.items.filter(j => j.state === "failed").length]].map(([label, value]) =>
        <Paper key={label} variant="outlined" sx={{ p: 2.5, flex: 1 }}><Typography color="text.secondary">{label}</Typography><Typography variant="h4" fontWeight={700}>{value}</Typography></Paper>)}
    </Stack>
    <Paper variant="outlined" onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
      sx={{ p: 5, textAlign: "center", borderStyle: "dashed", borderColor: drag ? "#e50914" : "divider", bgcolor: drag ? "action.hover" : "background.paper" }}>
      <CloudUploadOutlinedIcon sx={{ fontSize: 48, color: "text.secondary" }} />
      <Typography variant="h6" fontWeight={700}>Trascina qui i video</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>MP4 e MKV · fino a 20 GB per file, se lo spazio lo consente</Typography>
      <Button variant="contained" disabled={busy} onClick={() => input.current?.click()}>Seleziona file</Button>
      <input ref={input} type="file" accept=".mp4,.mkv,video/mp4,video/x-matroska" multiple hidden onChange={e => { add(e.target.files); e.target.value = ""; }} />
    </Paper>
    <FormControlLabel control={<Checkbox checked={authorized} disabled={busy} onChange={e => setAuthorized(e.target.checked)} />}
      label="Confermo di possedere i diritti necessari per distribuire i video caricati." />
    <Stack direction="row" gap={2} flexWrap="wrap">
      <Button variant="contained" disabled={busy || !authorized || !selected.length || !remote.persistent} onClick={uploadAll}>{busy ? "Caricamento..." : "Carica o riprendi tutti"}</Button>
      <Button component={Link} to="/archivio-locale" variant="outlined">Apri archivio locale</Button>
      <Button disabled={busy} onClick={() => { setSelected([]); setProgress({}); }}>Svuota selezione</Button>
    </Stack>
    {selected.map(f => { const p = progress[key(f)] || {}; return <Paper key={key(f)} variant="outlined" sx={{ p: 2 }} data-testid="studio-file">
      <Typography noWrap fontWeight={600}>{f.name}</Typography>
      <Typography variant="caption" color="text.secondary" data-testid="studio-file-state">{localLabel(p)}</Typography>
      <LinearProgress variant="determinate" value={p.percent || 0} sx={{ my: 1, height: 6, borderRadius: 3 }} />
      <Typography variant="caption" sx={{ fontVariantNumeric: "tabular-nums" }}>
        {p.percent || 0}% · {formatSize(p.sent || 0)} di {formatSize(f.size)}
        {p.state === "uploading" && p.speed > 0 && <> · {formatSize(p.speed)}/s · {formatTime(p.eta)} rimanenti</>}
      </Typography>
      {p.error && <Alert severity="error" sx={{ mt: 1 }}>{p.error}</Alert>}
    </Paper>; })}
      <BunnyUrlImportPanel notify={(message: string, severity: "success" | "error") => setTorrentNotice({ message, severity })} />
      <EpisodeMarkersPanel notify={(message: string, severity: "success" | "error") => setTorrentNotice({ message, severity })} />
      <TorrentSourcesPanel notify={(message: string, severity: "success" | "error") => setTorrentNotice({ message, severity })} />
      {torrentNotice && <Alert severity={torrentNotice.severity} onClose={() => setTorrentNotice(null)}>{torrentNotice.message}</Alert>}
    <Typography variant="h6">Coda e archivio</Typography>
    {remote.items.length === 0 && <Typography color="text.secondary">Nessun caricamento registrato.</Typography>}
    {remote.items.map(j => <Paper key={j.id} variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={2}>
        <Box sx={{ minWidth: 0 }}><Typography noWrap fontWeight={600}>{j.title}</Typography><Typography variant="caption" color="text.secondary">{j.key} · {formatSize(j.size)}</Typography></Box>
        <Chip size="small" data-testid="studio-job-state" color={JOB_STATES[j.state]?.color || "default"} label={JOB_STATES[j.state]?.label || j.state} />
      </Stack>
      {(j.state === "uploading" || j.state === "interrupted") && <LinearProgress variant="determinate" value={Math.min(100, 100 * j.offset / j.size)} sx={{ my: 1 }} />}
      {(j.state === "uploading" || j.state === "interrupted") && <Typography variant="caption" color="text.secondary">{formatSize(j.offset)} di {formatSize(j.size)}{j.state === "interrupted" ? " · seleziona di nuovo lo stesso file per riprendere" : ""}</Typography>}
      {j.reason && <Alert severity={j.state === "failed" ? "error" : "info"} sx={{ mt: 1 }}>{j.reason}</Alert>}
      {["uploading", "interrupted", "queued", "failed"].includes(j.state) && <Box sx={{ mt: 1 }}>
        <Button size="small" color="error" onClick={() => cancel(j)}>{j.state === "failed" || j.state === "queued" ? "Rimuovi dalla coda" : "Annulla caricamento"}</Button>
      </Box>}
    </Paper>)}
    <Alert severity="info">Se un titolo è ambiguo, rinomina il file aggiungendo [tmdb-ID]. Per le serie usa Titolo S01E01.mp4 oppure Titolo S01E01.mkv. Gli MKV vengono convertiti in contenitore MP4 senza ricodificare il video, se il codec è compatibile; le tracce audio possono essere convertite in AAC. I sottotitoli incorporati non vengono importati. I file vengono pubblicati nell'archivio dopo l'analisi FFprobe; il player dipende dal codec disponibile nel browser. L'importatore deve rimanere in esecuzione.</Alert>
  </Stack>;
}
