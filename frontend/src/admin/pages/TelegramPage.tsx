// @ts-nocheck
/** Admin › Telegram: canale automatico con i nuovi titoli del sito. */
import { useCallback, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Switch from "@mui/material/Switch";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import { adminAPI } from "../services/api";

async function req(path: string, options: RequestInit = {}) {
  const token = adminAPI.getToken();
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.detail || "Richiesta non riuscita");
  return data;
}

const card = { p: 3, mb: 3, bgcolor: "rgba(20,20,20,0.8)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 3 };

const STEPS = [
  ["Crea il bot", "Su Telegram apri @BotFather, scrivi /newbot e scegli nome (es. «doveguardarlo») e username (es. doveguardarlo_bot). Ti dà un token: non scriverlo a nessuno."],
  ["Metti il token su Render", "Render › flixit-backend › Environment › Add variable: nome TELEGRAM_BOT_TOKEN, valore il token. Salva: il backend si riavvia da solo."],
  ["Crea il canale", "Telegram › Nuovo canale › pubblico, link per esempio t.me/doveguardarlo. Nelle impostazioni del canale aggiungi il bot come amministratore con il permesso «Pubblica messaggi»."],
  ["Crea il gruppo per chiacchierare", "Nuovo gruppo (es. «doveguardarlo – Chiacchiere»). Poi nel canale: Impostazioni › Discussione › scegli il gruppo. Così sotto ogni titolo si può commentare e il gruppo è la chat di tutti."],
  ["Collega tutto qui sotto", "Scrivi il nome del canale (@doveguardarlo) e il link del gruppo, salva, premi «Messaggio di benvenuto» per provare e poi attiva la pubblicazione automatica."],
];

export default function TelegramPage() {
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({ channel: "", chat_link: "", max_per_run: 4 });
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await req("/api/admin/telegram/status");
      setStatus(data);
      setForm({ channel: data.channel || "", chat_link: data.chat_link || "", max_per_run: data.max_per_run || 4 });
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const act = async (key, fn, ok) => {
    setBusy(key);
    setMessage(null);
    try {
      const result = await fn();
      setMessage({ type: "success", text: typeof ok === "function" ? ok(result) : ok });
      await load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setBusy("");
    }
  };

  const save = (extra = {}) => act("save", () => req("/api/admin/telegram/settings", { method: "PUT", body: JSON.stringify({ ...form, ...extra }) }), "Impostazioni salvate.");

  const describeRun = (r) => {
    if (!r) return "";
    if (r.error) throw new Error(r.error);
    if (r.baseline) return `Prima attivazione: ${r.baseline} titoli già presenti segnati come pubblicati. D'ora in poi arrivano solo le novità.`;
    if (!r.sent) return "Nessun titolo nuovo da pubblicare in questo momento.";
    return `Pubblicati ${r.sent} titoli: ${r.titles.join(", ")}${r.waiting ? ` (altri ${r.waiting} al prossimo giro)` : ""}.`;
  };

  if (!status) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 10 }}>
        {message ? <Alert severity="error">{message.text}</Alert> : <CircularProgress sx={{ color: "#e50914" }} />}
      </Box>
    );
  }

  const ready = status.token_set && !status.bot?.error && !!status.channel;

  return (
    <Box data-testid="telegram-page">
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 700, color: "#fff" }}>Canale Telegram</Typography>
        <Typography variant="body2" sx={{ color: "grey.500", mt: 0.5 }}>
          Ogni {status.interval_minutes} minuti i nuovi film e serie arrivati sul sito vengono pubblicati da soli sul canale, con locandina, piattaforme e pulsante «Dove guardarlo».
        </Typography>
      </Box>

      {message ? <Alert severity={message.type} sx={{ mb: 3 }} onClose={() => setMessage(null)}>{message.text}</Alert> : null}

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 2 }}>Stato</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(4, 1fr)" }, gap: 2 }}>
          {[
            ["Bot", status.token_set ? (status.bot?.username ? "@" + status.bot.username : status.bot?.error || "token presente") : "token mancante", status.token_set && !status.bot?.error],
            ["Canale", status.channel || "non impostato", !!status.channel],
            ["Pubblicazione automatica", status.enabled ? "attiva" : "spenta", status.enabled],
            ["Titoli pubblicati", String(status.posted), true],
          ].map(([label, value, good]) => (
            <Box key={label} sx={{ p: 2, borderRadius: 2, bgcolor: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
              <Typography sx={{ color: "grey.500", fontSize: 12 }}>{label}</Typography>
              <Typography sx={{ color: good ? "#7ee89c" : "#ffb4b9", fontWeight: 700, mt: 0.5, wordBreak: "break-all" }}>{value}</Typography>
            </Box>
          ))}
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mt: 2.5, flexWrap: "wrap" }}>
          <Switch checked={!!status.enabled} disabled={!ready || busy === "save"} onChange={(e) => save({ enabled: e.target.checked })} />
          <Typography sx={{ color: "#fff" }}>Pubblica in automatico i nuovi titoli</Typography>
        </Box>
        {!status.token_set ? (
          <Alert severity="warning" sx={{ mt: 2 }}>Manca il token del bot: segui i passi 1 e 2 qui sotto.</Alert>
        ) : null}
      </Paper>

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 2 }}>Collegamento</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr 160px" }, gap: 2 }}>
          <TextField label="Canale" placeholder="@doveguardarlo" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} size="small" />
          <TextField label="Link del gruppo per chiacchierare" placeholder="https://t.me/..." value={form.chat_link} onChange={(e) => setForm({ ...form, chat_link: e.target.value })} size="small" />
          <TextField label="Titoli per giro" type="number" inputProps={{ min: 1, max: 10 }} value={form.max_per_run} onChange={(e) => setForm({ ...form, max_per_run: Number(e.target.value) })} size="small" />
        </Box>
        <Box sx={{ display: "flex", gap: 1.5, mt: 2.5, flexWrap: "wrap" }}>
          <Button variant="contained" onClick={() => save()} disabled={!!busy} sx={{ bgcolor: "#fff", color: "#000", fontWeight: 700, "&:hover": { bgcolor: "#e6e6e6" } }}>Salva</Button>
          <Button variant="outlined" disabled={!ready || !!busy} onClick={() => act("test", () => req("/api/admin/telegram/test", { method: "POST" }), "Messaggio di benvenuto inviato al canale.")}>Messaggio di benvenuto</Button>
          <Button variant="outlined" disabled={!ready || !!busy} onClick={() => act("run", () => req("/api/admin/telegram/run", { method: "POST", body: "{}" }), describeRun)}>Pubblica le novità ora</Button>
          <Button variant="text" disabled={!ready || !!busy} onClick={() => act("send", () => req("/api/admin/telegram/run", { method: "POST", body: JSON.stringify({ send_current: true }) }), describeRun)} sx={{ color: "grey.400" }}>Pubblica anche i titoli attuali</Button>
          {busy ? <CircularProgress size={22} sx={{ color: "#e50914", alignSelf: "center" }} /> : null}
        </Box>
        <Typography sx={{ color: "grey.500", fontSize: 13, mt: 2 }}>
          Alla prima attivazione i titoli già presenti sul sito vengono solo segnati, così il canale non si riempie di vecchi post: da lì in poi arrivano solo le novità.
        </Typography>
      </Paper>

      {status.recent?.length ? (
        <Paper elevation={0} sx={card}>
          <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 1.5 }}>Ultimi post</Typography>
          {status.recent.map((row) => (
            <Box key={row.key} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1, borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <Typography sx={{ color: "#fff" }}>{row.title}</Typography>
              <Typography sx={{ color: "grey.500", fontSize: 13 }}>{row.at ? new Date(row.at).toLocaleString("it-IT") : ""}</Typography>
            </Box>
          ))}
        </Paper>
      ) : null}

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 2 }}>Come si crea (una volta sola)</Typography>
        {STEPS.map(([title, text], index) => (
          <Box key={title} sx={{ display: "flex", gap: 2, mb: 2 }}>
            <Box sx={{ flex: "none", width: 30, height: 30, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "rgba(229,9,20,0.18)", color: "#ff6b78", fontWeight: 800 }}>{index + 1}</Box>
            <Box>
              <Typography sx={{ color: "#fff", fontWeight: 700 }}>{title}</Typography>
              <Typography sx={{ color: "grey.400", fontSize: 14, lineHeight: 1.6 }}>{text}</Typography>
            </Box>
          </Box>
        ))}
      </Paper>
    </Box>
  );
}
