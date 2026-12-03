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
  ["Crea il gruppo per chiacchierare", "Nuovo gruppo (es. «doveguardarlo – Chat»). Non serve collegarlo come «Discussione» del canale: i post restano solo nel canale e il gruppo è solo per parlare. Copia il suo link d'invito."],
  ["Collega tutto qui sotto", "Scrivi il nome del canale (@doveguardarlo) e il link del gruppo, salva, premi «Messaggio di benvenuto» per provare e poi attiva la pubblicazione automatica."],
];


const MOD_STEPS = [
  ["Crea il bot della community", "In @BotFather scrivi /newbot (es. «doveguardarlo Guardiano», username doveguardarlo_mod_bot)."],
  ["Metti il suo token su Render", "Render › flixit-backend › Environment: aggiungi TELEGRAM_MOD_BOT_TOKEN con il token del nuovo bot. Se non lo metti, il gruppo usa lo stesso bot del canale."],
  ["Aggiungilo al gruppo come amministratore", "Dal profilo del bot › «Aggiungi a gruppo o canale» › il gruppo. Permessi: Elimina messaggi, Banna utenti, Fissa messaggi."],
  ["Collega e accendi", "Premi «Collega il bot al gruppo», scrivi un messaggio qualsiasi nel gruppo (così lo riconosce), poi accendi la moderazione e pubblica le regole."],
];

function ModerationPanel({ notify }) {
  const [mod, setMod] = useState(null);
  const [rules, setRules] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await req("/api/admin/telegram/mod");
      setMod(data);
      setRules((data.rules || []).join("\n"));
    } catch (err) {
      notify({ type: "error", text: err.message });
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, text) => {
    setBusy(key);
    try {
      await fn();
      notify({ type: "success", text });
      await load();
    } catch (err) {
      notify({ type: "error", text: err.message });
    } finally {
      setBusy("");
    }
  };

  const save = (extra, text = "Moderazione aggiornata.") =>
    run("save", () => req("/api/admin/telegram/mod", { method: "PUT", body: JSON.stringify(extra) }), text);

  if (!mod) return <Paper elevation={0} sx={card}><CircularProgress size={22} sx={{ color: "#e50914" }} /></Paper>;

  const flags = [
    ["enabled", "Moderazione automatica attiva"],
    ["check_piracy", "Blocca pirateria (siti pirata, torrent, «film gratis»)"],
    ["check_insults", "Blocca insulti e volgarità"],
    ["check_links", "Blocca spam, link esterni e inoltri da altri canali"],
    ["check_flood", "Blocca il flood (6 messaggi in 10 secondi)"],
    ["welcome", "Benvenuto con le regole ai nuovi iscritti"],
    ["delete_channel_copies", "Togli dal gruppo le copie dei post del canale"],
  ];

  return (
    <>
      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 0.5 }}>Gruppo e moderazione</Typography>
        <Typography sx={{ color: "grey.400", fontSize: 14, mb: 2 }}>
          Un bot controlla i messaggi del gruppo: chi infrange una regola riceve un'ammonizione e il messaggio sparisce. Alla {mod.max_warnings}ª ammonizione viene bannato.
          Gli amministratori possono rispondere a un messaggio con <b>/ammonisci</b>, <b>/perdona</b> o <b>/ammonizioni</b>; tutti possono scrivere <b>/regole</b>.
        </Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, gap: 2, mb: 2 }}>
          {[
            ["Bot", mod.token_set ? (mod.bot?.username ? "@" + mod.bot.username + (mod.bot.separate ? "" : " (stesso del canale)") : mod.bot?.error || "…") : "token mancante", mod.token_set && !mod.bot?.error],
            ["Collegamento", mod.webhook?.active ? "attivo" : "da collegare", !!mod.webhook?.active],
            ["Gruppo", mod.chat_title || (mod.chat_id ? String(mod.chat_id) : "non ancora riconosciuto"), !!mod.chat_id],
          ].map(([label, value, good]) => (
            <Box key={label} sx={{ p: 2, borderRadius: 2, bgcolor: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
              <Typography sx={{ color: "grey.500", fontSize: 12 }}>{label}</Typography>
              <Typography sx={{ color: good ? "#7ee89c" : "#ffb4b9", fontWeight: 700, mt: 0.5, wordBreak: "break-all" }}>{value}</Typography>
            </Box>
          ))}
        </Box>
        {mod.webhook?.error ? <Alert severity="warning" sx={{ mb: 2 }}>Ultimo errore di Telegram: {mod.webhook.error}</Alert> : null}
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", mb: 2 }}>
          <Button variant={mod.webhook?.active ? "outlined" : "contained"} disabled={!mod.token_set || !!busy} onClick={() => run("connect", () => req("/api/admin/telegram/mod/connect", { method: "POST" }), "Bot collegato: ora scrivi un messaggio nel gruppo per farlo riconoscere.")}>
            {mod.webhook?.active ? "Ricollega il bot" : "Collega il bot al gruppo"}
          </Button>
          <Button variant="outlined" disabled={!mod.chat_id || !!busy} onClick={() => run("rules", () => req("/api/admin/telegram/mod/rules", { method: "POST" }), "Regole pubblicate e fissate in cima al gruppo.")}>
            Pubblica e fissa le regole
          </Button>
          {busy ? <CircularProgress size={22} sx={{ color: "#e50914", alignSelf: "center" }} /> : null}
        </Box>
        {flags.map(([key, label]) => (
          <Box key={key} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Switch checked={!!mod[key]} disabled={!!busy} onChange={(e) => save({ [key]: e.target.checked })} />
            <Typography sx={{ color: "#fff", fontSize: 14.5 }}>{label}</Typography>
          </Box>
        ))}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mt: 2 }}>
          <TextField label="Ammonizioni prima del ban" type="number" size="small" sx={{ width: 220 }} inputProps={{ min: 1, max: 10 }} value={mod.max_warnings}
            onChange={(e) => setMod({ ...mod, max_warnings: Number(e.target.value) })} onBlur={() => save({ max_warnings: mod.max_warnings })} />
        </Box>
      </Paper>

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 1 }}>Regole della community</Typography>
        <Typography sx={{ color: "grey.400", fontSize: 14, mb: 2 }}>Una regola per riga. Il bot le mostra con /regole, ai nuovi iscritti e quando le pubblichi.</Typography>
        <TextField multiline minRows={6} fullWidth value={rules} onChange={(e) => setRules(e.target.value)} />
        <Button variant="contained" sx={{ mt: 2 }} disabled={!!busy} onClick={() => save({ rules: rules.split("\n") }, "Regole salvate.")}>Salva le regole</Button>
      </Paper>

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 1.5 }}>Ammoniti</Typography>
        {mod.warned?.length ? mod.warned.map((row) => (
          <Box key={row.user_id} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, py: 1.25, borderBottom: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap" }}>
            <Box>
              <Typography sx={{ color: "#fff", fontWeight: 650 }}>{row.name || "Utente"}{row.username ? ` · @${row.username}` : ""}</Typography>
              <Typography sx={{ color: row.banned ? "#ff8a93" : "grey.500", fontSize: 13 }}>{row.banned ? "Bannato" : `${row.count}/${mod.max_warnings} ammonizioni`}</Typography>
            </Box>
            <Button size="small" variant="outlined" disabled={!!busy} onClick={() => run("reset", () => req("/api/admin/telegram/mod/reset", { method: "POST", body: JSON.stringify({ user_id: row.user_id, chat_id: row.chat_id, unban: !!row.banned }) }), row.banned ? "Utente sbloccato e ammonizioni azzerate." : "Ammonizioni azzerate.")}>
              {row.banned ? "Sblocca" : "Azzera"}
            </Button>
          </Box>
        )) : <Typography sx={{ color: "grey.500", fontSize: 14 }}>Nessuno ammonito: la community si comporta bene.</Typography>}
        {mod.recent?.length ? (
          <>
            <Typography sx={{ color: "grey.400", fontWeight: 700, fontSize: 13, mt: 2.5, mb: 1 }}>Ultimi interventi</Typography>
            {mod.recent.map((row, index) => (
              <Typography key={index} sx={{ color: "grey.400", fontSize: 13, py: 0.5 }}>
                {new Date(row.at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {row.name} · {mod.reasons?.[row.reason] || row.reason} ({row.count}/{mod.max_warnings})
              </Typography>
            ))}
          </>
        ) : null}
      </Paper>

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 2 }}>Come si attiva il bot della community</Typography>
        {MOD_STEPS.map(([title, text], index) => (
          <Box key={title} sx={{ display: "flex", gap: 2, mb: 2 }}>
            <Box sx={{ flex: "none", width: 30, height: 30, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "rgba(229,9,20,0.18)", color: "#ff6b78", fontWeight: 800 }}>{index + 1}</Box>
            <Box>
              <Typography sx={{ color: "#fff", fontWeight: 700 }}>{title}</Typography>
              <Typography sx={{ color: "grey.400", fontSize: 14, lineHeight: 1.6 }}>{text}</Typography>
            </Box>
          </Box>
        ))}
      </Paper>
    </>
  );
}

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
    if (!r.sent && r.errors?.length) throw new Error(`Telegram non ha accettato il post: ${r.errors.join(" · ")}`);
    if (!r.sent) return r.checked
      ? `Tutti i ${r.checked} titoli attuali disponibili in Italia sono già stati pubblicati sul canale.`
      : "Nessun titolo nuovo da pubblicare in questo momento.";
    const failed = r.errors?.length ? ` Non pubblicati: ${r.errors.join(" · ")}.` : "";
    return `Pubblicati ${r.sent} titoli: ${r.titles.join(", ")}${r.waiting ? ` (altri ${r.waiting} al prossimo giro)` : ""}.${failed}`;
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

      <ModerationPanel notify={setMessage} />

      <Paper elevation={0} sx={card}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: "#fff", mb: 2 }}>Come si crea il canale (una volta sola)</Typography>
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
