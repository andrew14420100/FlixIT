// @ts-nocheck
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, FormControlLabel,
  Paper, Stack, TextField, Typography,
} from "@mui/material";
import { api, fieldSx, redBtn } from "./shared";
import { parseBunnyUrlImport } from "./bunnyUrlImport";

const STATUS = {
  queued: { label: "In coda su Bunny", color: "success" },
  duplicate: { label: "Duplicato", color: "warning" },
  error: { label: "Errore", color: "error" },
};

export default function BunnyUrlImportPanel({ notify }) {
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState("");
  const [baseTitle, setBaseTitle] = useState("");
  const [season, setSeason] = useState("");
  const [startEpisode, setStartEpisode] = useState("1");
  const [lines, setLines] = useState("");
  const [rights, setRights] = useState(false);
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api("/api/admin/torrent/sources/bunny/fetch-url/status")
      .then((data) => { if (alive) setConfig(data); })
      .catch((e) => { if (alive) setConfigError(e.message || "Stato import Bunny non disponibile."); });
    return () => { alive = false; };
  }, []);

  const parsed = useMemo(
    () => parseBunnyUrlImport(lines, { baseTitle, season, startEpisode }),
    [lines, baseTitle, season, startEpisode],
  );
  const canSend = Boolean(config?.configured) && rights && !sending
    && parsed.items.length > 0 && parsed.errors.length === 0;

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    setError("");
    setReport(null);
    try {
      const data = await api("/api/admin/torrent/sources/bunny/fetch-url", {
        method: "POST",
        body: JSON.stringify({
          rights_confirmed: true,
          items: parsed.items.map(({ title, url }) => ({ title, url })),
        }),
      });
      setReport(data);
      const s = data.summary || {};
      notify?.(`Import Bunny: ${s.queued || 0} in coda, ${s.duplicate || 0} duplicati, ${s.error || 0} errori`,
        s.error ? "error" : "success");
    } catch (e) {
      setError(e.message || "Import non riuscito.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} data-testid="bunny-url-import-panel">
      <Stack spacing={2}>
        <Box>
          <Typography variant="h6" fontWeight={700}>Importa su Bunny da link diretti</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            Solo link diretti a file video di cui hai i diritti: non pagine, player o link
            generati da JavaScript. Bunny scarica il file dai suoi server, senza passare dal
            tuo PC; se il link è firmato deve restare valido per tutto il trasferimento.
            A codifica finita il titolo entra nel catalogo con la sincronizzazione esistente.
          </Typography>
        </Box>

        {configError ? <Alert severity="error">{configError}</Alert> : null}
        {config && !config.configured ? (
          <Alert severity="warning" data-testid="bunny-url-import-unconfigured">
            Import non ancora attivo: aggiungi su Render la variabile{" "}
            <strong>FLIXIT_BUNNY_STREAM_WRITE_KEY</strong> con la chiave API completa della
            libreria Bunny Stream (non quella di sola lettura
            FLIXIT_BUNNY_STREAM_READ_KEY)
            {config.library_configured ? "." : " e FLIXIT_BUNNY_STREAM_LIBRARY_ID con l'ID della libreria."}
          </Alert>
        ) : null}

        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "2fr 1fr 1fr" } }}>
          <TextField
            label="Titolo base (facoltativo)" size="small" value={baseTitle}
            onChange={(e) => setBaseTitle(e.target.value)} sx={fieldSx}
            inputProps={{ "data-testid": "bunny-url-import-base-title" }}
            helperText="Es. nome della serie"
          />
          <TextField
            label="Stagione" size="small" type="number" value={season}
            onChange={(e) => setSeason(e.target.value)} sx={fieldSx}
            inputProps={{ min: 1, max: 99, "data-testid": "bunny-url-import-season" }}
            helperText="Per generare S01E01…"
          />
          <TextField
            label="Episodio iniziale" size="small" type="number" value={startEpisode}
            onChange={(e) => setStartEpisode(e.target.value)} sx={fieldSx}
            inputProps={{ min: 1, max: 9999, "data-testid": "bunny-url-import-start-episode" }}
          />
        </Box>

        <TextField
          label="Link diretti (uno per riga, massimo 200)"
          multiline minRows={6} maxRows={14} value={lines}
          onChange={(e) => setLines(e.target.value)} sx={fieldSx}
          inputProps={{ "data-testid": "bunny-url-import-lines", style: { fontFamily: "monospace", fontSize: 13 } }}
          helperText="Formato: Titolo | https://…/file.mp4 — oppure solo URL, con titolo base e stagione qui sopra."
        />

        {parsed.totalLines > 0 ? (
          <Box data-testid="bunny-url-import-preview">
            <Typography variant="body2" color="text.secondary">
              Anteprima: {parsed.items.length} pronti su {parsed.totalLines} righe
              {parsed.errors.length ? ` · ${parsed.errors.length} da correggere` : ""}
            </Typography>
            {parsed.items.slice(0, 5).map((item) => (
              <Typography key={item.line} variant="body2" noWrap>• {item.title}</Typography>
            ))}
            {parsed.items.length > 5 ? (
              <Typography variant="body2" color="text.secondary">…e altri {parsed.items.length - 5}</Typography>
            ) : null}
            {parsed.errors.slice(0, 5).map((item, index) => (
              <Alert key={index} severity="error" sx={{ mt: 1 }}>{item.message}</Alert>
            ))}
          </Box>
        ) : null}

        <FormControlLabel
          control={(
            <Checkbox
              checked={rights} onChange={(e) => setRights(e.target.checked)}
              inputProps={{ "data-testid": "bunny-url-import-rights" }}
            />
          )}
          label="Confermo di avere i diritti necessari per importare e distribuire questi video."
        />
        <Typography variant="caption" color="text.secondary" sx={{ mt: -1 }}>
          È solo una tua conferma da admin: non devi caricare documenti e il sito non
          verifica la sorgente.
        </Typography>

        {error ? <Alert severity="error">{error}</Alert> : null}

        <Box>
          <Button
            variant="contained" disabled={!canSend} onClick={submit} sx={redBtn}
            data-testid="bunny-url-import-submit"
          >
            {sending ? <CircularProgress size={18} sx={{ color: "#fff", mr: 1 }} /> : null}
            {sending ? "Invio a Bunny…" : `Importa ${parsed.items.length || ""} su Bunny`}
          </Button>
          {!config && !configError ? (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 2 }}>
              Verifica configurazione…
            </Typography>
          ) : null}
        </Box>

        {report ? (
          <Box data-testid="bunny-url-import-report">
            <Typography fontWeight={700}>
              Risultato: {report.summary.queued} in coda · {report.summary.duplicate} duplicati ·{" "}
              {report.summary.error} errori
            </Typography>
            <Stack spacing={1} sx={{ mt: 1 }}>
              {report.items.map((item, index) => (
                <Box
                  key={index}
                  sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}
                >
                  <Chip
                    size="small" color={STATUS[item.status]?.color || "default"}
                    label={STATUS[item.status]?.label || item.status}
                  />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
                      {item.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
                      {item.message}{item.guid ? ` · Bunny ${item.guid}` : ""}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Stack>
          </Box>
        ) : null}
      </Stack>
    </Paper>
  );
}
