# Generazione dei trailer da Bunny Stream

Lo Studio salva il lavoro in MongoDB. Un worker FFmpeg legge un lavoro per volta,
carica il trailer MP4 su Bunny Storage e ne conferma la disponibilità al backend.
Il sito usa l'MP4 come trailer principale della scheda. Le durate disponibili
sono 60, 90 e 120 secondi. Il valore iniziale è 90 secondi.

## Bunny

Crea una Storage Zone dedicata ai trailer e collegala a una Pull Zone CDN.
Prendi nota dell'host di upload, del nome e della password della Storage Zone
e dell'indirizzo HTTPS della Pull Zone. I file MP4 sono pubblici tramite il
CDN. La libreria Bunny Stream rimane la sorgente dei video completi.

## Backend Render

Imposta queste variabili sul backend esistente.

| Variabile | Valore |
|---|---|
| `FLIXIT_TRAILER_BUNNY_HOST` | Host CDN della libreria Bunny Stream, ad esempio `vz-4dc8b930-fdd.b-cdn.net` |
| `FLIXIT_TRAILER_PUBLIC_ORIGIN` | Indirizzo HTTPS della Pull Zone collegata alla Storage Zone dei trailer |
| `FLIXIT_TRAILER_WORKER_TOKEN` | Segreto casuale condiviso con il worker |

## Worker FFmpeg

Per l'elaborazione continua, crea un Background Worker Render collegato al
repository. Il servizio è a pagamento. Scegli il runtime Docker, la directory
radice `local-video`, il contesto Docker `.` e il Dockerfile
`./trailer-deploy/Dockerfile`. Usa il
ramo di collaudo per la prova e il ramo `produzione` dopo la promozione.
Il worker usa file temporanei e il servizio può funzionare senza disco persistente.

| Variabile del worker | Valore |
|---|---|
| `FLIXIT_TRAILER_API_ORIGIN` | URL HTTPS del backend Render |
| `FLIXIT_TRAILER_BUNNY_HOST` | Lo stesso host Bunny Stream del backend |
| `FLIXIT_TRAILER_REFERER` | `https://doveguardarlo.eu/` |
| `FLIXIT_TRAILER_WORKER_TOKEN` | Lo stesso segreto del backend |
| `FLIXIT_TRAILER_STORAGE_HOST` | Host API indicato dalla Storage Zone, ad esempio `storage.bunnycdn.com` |
| `FLIXIT_TRAILER_STORAGE_ZONE` | Nome della Storage Zone |
| `FLIXIT_TRAILER_STORAGE_KEY` | Password della Storage Zone |

Le stesse variabili consentono di avviare il worker su un computer con Python
e FFmpeg tramite `python local-video/trailer_worker.py`. In questa modalità
la coda viene elaborata mentre il processo è in esecuzione.

## Collaudo

Accoda in Studio un HLS VOD autorizzato dalla libreria Bunny, attendi
«Trailer pronto» e prova l'MP4 nella scheda. Verifica che il player consenta
di saltare verso la fine del trailer e che «Guarda» apra il video completo.

Disattivare o rimuovere una sorgente la esclude dalla scheda. Per ritirare anche
l'URL precedente, rimuovi il relativo MP4 dalla Storage Zone e svuota la cache
CDN di quell'URL.

## Importazione automatica da Bunny Stream nello Studio

Sul backend Render aggiungi `FLIXIT_BUNNY_STREAM_LIBRARY_ID` con l'ID numerico
della libreria e `FLIXIT_BUNNY_STREAM_READ_KEY` con la sua chiave API di sola
lettura. Usa il medesimo `FLIXIT_TRAILER_BUNNY_HOST` della configurazione sopra.

In Bunny Stream, nelle impostazioni della libreria, configura come URL del
webhook `https://doveguardarlo.eu/api/webhooks/bunny-stream` dopo la pubblicazione.
Il sito verifica la firma e importa il video dopo la codifica completa.

- Per associare subito un film, imposta il titolo Bunny come
  `[tmdb:movie:12345] Titolo del film`.
- Per associare subito un episodio, usa
  `[tmdb:tv:12345:1:2] Titolo della serie` per stagione 1, episodio 2.
- Senza un riferimento valido, apri **Studio → Sorgenti HLS → Video Bunny da associare**.
  Seleziona il titolo TMDB nel modulo già compilato e salva.

Quando la sorgente viene associata, «Guarda» è disponibile e il trailer entra
in coda. La sola ricezione del webhook funziona sul backend web esistente.
Il montaggio richiede che il worker descritto sopra sia in esecuzione.

Il backend sincronizza la libreria all’avvio e cinque minuti dopo ogni scansione, anche con Studio chiuso. Il webhook continua a gestire gli eventi in tempo reale. Una corrispondenza TMDB univoca
collega il video e accoda un trailer di 90 secondi. Per le serie sono
riconosciuti sia `S01E07` sia `[s1] [e7]`. I video con titolo ambiguo
rimangono da associare nello Studio. Le sorgenti già collegate restano al loro posto.
Se la libreria ha altre pagine, **Importa altri video** continua dalla pagina successiva.

## Import da link diretti (Studio)

Per far recuperare a Bunny file video già ospitati altrove serve anche la
chiave di scrittura: sul backend Render aggiungi
`FLIXIT_BUNNY_STREAM_WRITE_KEY` con la **chiave API completa** della libreria
Bunny Stream. È distinta da `FLIXIT_BUNNY_STREAM_READ_KEY` (sola lettura,
usata da sincronizzazione e webhook) e non va mai messa nel frontend.

Poi in **Studio → Importa su Bunny da link diretti** incolla fino a 200 righe
`Titolo | https://…/file.mp4`, oppure solo URL con titolo base e stagione per
generare automaticamente `Titolo S01E01`, `S01E02`, ecc. Sono accettati solo
link diretti a file video (mp4, mkv, mov, webm, m4v, avi), non pagine o
player; eventuali link firmati devono restare validi durante il trasferimento.
La conferma dei diritti è obbligatoria ed è una semplice conferma dell'admin:
non richiede documenti né verifiche del sito sorgente. Gli invii sono
deduplicati (batch, import precedenti e titoli già presenti) e il pannello
mostra un report per link; a codifica finita la sincronizzazione esistente
registra il video e lo associa come gli altri contenuti Bunny.
