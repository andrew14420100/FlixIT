// @ts-nocheck
import React, { useState } from "react";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";

/** Marker Salta intro / Salta recap per episodio (tempi in secondi o mm:ss). */
function parseTime(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  const parts = text.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0) || parts.length > 3) return NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}
const show = (range, key) => (range ? String(Math.round(range[key])) : "");

export default function EpisodeMarkersPanel({ notify }) {
  const [form, setForm] = useState({ tmdb: "", season: "1", episode: "1",
    recapStart: "", recapEnd: "", introStart: "", introEnd: "" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((old) => ({ ...old, [key]: event.target.value }));
  const path = () => `/api/admin/tv/${Number(form.tmdb)}/${Number(form.season)}/${Number(form.episode)}/markers`;
  const validTarget = Number(form.tmdb) > 0 && Number(form.season) > 0 && Number(form.episode) > 0;

  async function call(method, body) {
    const token = localStorage.getItem("admin_token");
    const result = await fetch(path(), { method, cache: "no-store",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const data = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(typeof data.detail === "string" ? data.detail : "HTTP " + result.status);
    return data;
  }
  async function run(action) {
    if (!validTarget || busy) return;
    setBusy(true);
    try { await action(); }
    catch (error) { notify(error.message, "error"); }
    finally { setBusy(false); }
  }
  const load = () => run(async () => {
    const result = await fetch(path().replace("/api/admin/", "/api/public/"), { cache: "no-store" });
    const data = result.ok ? await result.json() : { intro: null, recap: null };
    setForm((old) => ({ ...old, recapStart: show(data.recap, "start"), recapEnd: show(data.recap, "end"),
      introStart: show(data.intro, "start"), introEnd: show(data.intro, "end") }));
    notify(data.intro || data.recap ? "Marker caricati" : "Nessun marker per questo episodio", "success");
  });
  const range = (start, end, label) => {
    const s = parseTime(start); const e = parseTime(end);
    if (s === null && e === null) return null;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw new Error(`Tempi ${label} non validi (secondi o mm:ss, fine dopo inizio)`);
    return { start: s, end: e };
  };
  const save = () => run(async () => {
    await call("PUT", { recap: range(form.recapStart, form.recapEnd, "recap"),
      intro: range(form.introStart, form.introEnd, "intro") });
    notify("Marker salvati: i pulsanti Salta e Salta intro compaiono nel player", "success");
  });
  const remove = () => run(async () => {
    await call("DELETE");
    setForm((old) => ({ ...old, recapStart: "", recapEnd: "", introStart: "", introEnd: "" }));
    notify("Marker rimossi", "success");
  });

  const field = (label, key, width = 130) => (
    <TextField label={label} value={form[key]} onChange={set(key)} size="small"
      inputProps={{ inputMode: "numeric" }} sx={{ width }} />
  );
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="episode-markers-panel">
      <Typography variant="h6" fontWeight={700}>Salta intro e recap</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Tempi per episodio in secondi o mm:ss. Lascia vuoto un intervallo per non mostrarne il pulsante.
        Senza marker il player non salta niente da solo.
      </Typography>
      <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
        {field("ID TMDB serie", "tmdb", 150)}{field("Stagione", "season", 110)}{field("Episodio", "episode", 110)}
        <Button variant="outlined" disabled={!validTarget || busy} onClick={load}>Carica</Button>
      </Stack>
      <Stack direction="row" gap={1.5} flexWrap="wrap" sx={{ mt: 2 }}>
        {field("Recap inizio", "recapStart")}{field("Recap fine", "recapEnd")}
        {field("Intro inizio", "introStart")}{field("Intro fine", "introEnd")}
      </Stack>
      <Stack direction="row" gap={1.5} sx={{ mt: 2 }}>
        <Button variant="contained" disabled={!validTarget || busy} onClick={save}>Salva marker</Button>
        <Button color="error" disabled={!validTarget || busy} onClick={remove}>Rimuovi</Button>
      </Stack>
      {!validTarget && <Alert severity="info" sx={{ mt: 2 }}>Inserisci ID TMDB, stagione ed episodio.</Alert>}
    </Paper>
  );
}
