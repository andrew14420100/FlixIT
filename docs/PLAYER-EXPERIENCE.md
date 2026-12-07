# Player: integrazione controlli multimediali

Base: d985e5536f265511410ba1040ac4675983a7c0d8. Branch indipendente dalla PR #65 di Claude.

## Modifiche
- Sottotitoli HLS dichiarati nel manifest e tracce native subtitles/captions, con menu e disattivazione; nessuna alterazione delle tracce metadata.
- Selezione audio nativa quando il browser espone audioTracks; mantenuta selezione HLS.
- Barra qualità e salto avanti visibili su mobile, gruppi a capo; video non ritagliato su desktop.
- Nessuna modifica alle sorgenti, ai limiti di piano, a Studio, al backend o alla pubblicazione.

## Verifiche ancora richieste
- Quality Gate e test visivo a 320/390/768 px e orientamento orizzontale.
- Verificare su contenuti autorizzati HLS con audio e sottotitoli, e MP4 con tracce native supportate dal browser. Controllare cambio episodio, fullscreen, focus, lingua, spegnimento sottotitoli e assenza di regressioni.
- Chromecast richiede ricevitore e verifica CORS, autorizzazioni e limiti di qualità; non implementato.
- URL firmati richiedono storage e firma lato server, credenziali autorizzate e rinnovo; non implementati.
- HDMario non integrato: nessuna API ufficiale o autorizzazione alla redistribuzione verificata. Non utilizzare resolver con account temporanei o aggiramento delle protezioni.
- Studio: mantenere storage persistente autorizzato; non promettere spazio gratuito illimitato.

Nessun deploy o merge autorizzato da questa PR. I test runtime non sono stati eseguiti durante la scrittura.
