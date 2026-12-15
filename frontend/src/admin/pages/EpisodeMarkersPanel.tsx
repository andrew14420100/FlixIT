// @ts-nocheck
import React, { useRef, useState } from "react";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";

/**
 * Marker Salta intro / Salta recap / titoli di coda per episodio
 * (tempi in secondi o mm:ss). Il rilevamento è automatico: parte anche al
 * primo play di un episodio e dal pulsante qui sotto per l'intera stagione;
 * i campi manuali servono solo a correggere un tempo sbagliato.
 */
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
    recapStart: "", recapEnd: "", introStart: "", introEnd: "", creditsStart: "" });
  const [busy, setBusy] = useState(false);
  // Campi presenti all'ultimo Carica: un campo vuoto mai caricato non va
  // mandato come null, altrimenti il backend lo registra come cancellazione
  // manuale e blocca il rilevamento automatico di quel campo.
  const loadedRef = useRef({ recap: false, intro: false, credits_start: false });
  const set = (key) => (event) => setForm((old) => ({ ...old, [key]: event.target.value }));
  const path = () => `/api/admin/tv/${Number(form.tmdb)}/${Number(form.season)}/${Number(form.episode)}/markers`;
  const validSeason = Number(form.tmdb) > 0 && Number(form.season) > 0;
  const validTarget = validSeason && Number(form.episode) > 0;

  async function call(method, body, url = path()) {
    const token = localStorage.getItem("admin_token");
    const result = await fetch(url, { method, cache: "no-store",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const data = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(typeof data.detail === "string" ? data.detail : "HTTP " + result.status);
    return data;
  }
  async function run(action, allowed = validTarget) {
    if (!allowed || busy) return;
    setBusy(true);
    try { await action(); }
    catch (error) { notify(error.message, "error"); }
    finally { setBusy(false); }
  }
  const load = () => run(async () => {
    const result = await fetch(path().replace("/api/admin/", "/api/public/"), { cache: "no-store" });
    const data = result.ok ? await result.json() : { intro: null, recap: null, credits_start: null };
    loadedRef.current = { recap: !!data.recap, intro: !!data.intro, credits_start: data.credits_start > 0 };
    setForm((old) => ({ ...old, recapStart: show(data.recap, "start"), recapEnd: show(data.recap, "end"),
      introStart: show(data.intro, "start"), introEnd: show(data.intro, "end"),
      creditsStart: data.credits_start > 0 ? String(Math.round(data.credits_start)) : "" }));
    notify(data.intro || data.recap || data.credits_start > 0 ? "Marker caricati"
      : "Nessun marker per questo episodio: il rilevamento automatico parte al primo play", "success");
  });
  const range = (start, end, label) => {
    const s = parseTime(start); const e = parseTime(end);
    if (s === null && e === null) return null;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw new Error(`Tempi ${label} non validi (secondi o mm:ss, fine dopo inizio)`);
    return { start: s, end: e };
  };
  const credits = () => {
    const value = parseTime(form.creditsStart);
    if (value === null) return null;
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error("Tempo crediti non valido (secondi o mm:ss dall'inizio episodio)");
    }
    return value;
  };
  const save = () => run(async () => {
    const payload = {};
    const recap = range(form.recapStart, form.recapEnd, "recap");
    const intro = range(form.introStart, form.introEnd, "intro");
    const creditsStart = credits();
    if (recap || loadedRef.current.recap) payload.recap = recap;
    if (intro || loadedRef.current.intro) payload.intro = intro;
    if (creditsStart !== null || loadedRef.current.credits_start) payload.credits_start = creditsStart;
    await call("PUT", payload);
    loadedRef.current = { recap: !!recap, intro: !!intro, credits_start: creditsStart !== null };
    notify("Marker salvati: Salta, Salta intro e prossimo episodio ai crediti compaiono nel player", "success");
  });
  const remove = () => run(async () => {
    await call("DELETE");
    loadedRef.current = { recap: false, intro: false, credits_start: false };
    setForm((old) => ({ ...old, recapStart: "", recapEnd: "", introStart: "", introEnd: "", creditsStart: "" }));
    notify("Marker rimossi", "success");
  });
  // Rilevamento automatico per l'intera stagione (intro + crediti): gira in
  // background sul backend, i marker compaiono man mano che vengono trovati.
  const detect = () => run(async () => {
    const data = await call("POST", null,
      `/api/admin/tv/${Number(form.tmdb)}/season/${Number(form.season)}/markers/detect`);
    notify(typeof data.message === "string" && data.message ? data.message
      : `Rilevamento avviato per la stagione ${Number(form.season)}: intro e crediti compaiono man mano che vengono trovati, può richiedere qualche minuto. Poi usa Carica per controllare un episodio.`,
    "success");
  }, validSeason);

  const field = (label, key, width = 130) => (
    <TextField label={label} value={form[key]} onChange={set(key)} size="small"
      inputProps={{ inputMode: "numeric" }} sx={{ width }} />
  );
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="episode-markers-panel">
      <Typography variant="h6" fontWeight={700}>Salta intro, recap e titoli di coda</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Intro e crediti vengono rilevati automaticamente, anche al primo play di un episodio:
        i pulsanti compaiono nel player senza ricaricare, entro qualche minuto.
        I tempi qui sotto (secondi o mm:ss) servono solo a correggere un rilevamento sbagliato;
        lascia vuoto un intervallo per non mostrarne il pulsante. «Crediti inizio» è il momento
        in cui parte il conto alla rovescia per il prossimo episodio.
      </Typography>
      <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
        {field("ID TMDB serie", "tmdb", 150)}{field("Stagione", "season", 110)}{field("Episodio", "episode", 110)}
        <Button variant="outlined" disabled={!validTarget || busy} onClick={load}>Carica</Button>
        <Button variant="contained" disabled={!validSeason || busy} onClick={detect}
          data-testid="episode-markers-detect">
          Rileva intro e crediti automaticamente
        </Button>
      </Stack>
      <Typography color="text.secondary" variant="body2" sx={{ mt: 1 }}>
        Il pulsante di rilevamento lavora su tutta la stagione indicata, in background.
      </Typography>
      <Stack direction="row" gap={1.5} flexWrap="wrap" sx={{ mt: 2 }}>
        {field("Recap inizio", "recapStart")}{field("Recap fine", "recapEnd")}
        {field("Intro inizio", "introStart")}{field("Intro fine", "introEnd")}
        {field("Crediti inizio", "creditsStart")}
      </Stack>
      <Stack direction="row" gap={1.5} sx={{ mt: 2 }}>
        <Button variant="contained" disabled={!validTarget || busy} onClick={save}>Salva marker</Button>
        <Button color="error" disabled={!validTarget || busy} onClick={remove}>Rimuovi</Button>
      </Stack>
      {!validSeason && <Alert severity="info" sx={{ mt: 2 }}>Inserisci ID TMDB e stagione (episodio solo per la correzione manuale).</Alert>}
    </Paper>
  );
}
