# Correzioni di stabilità (2.25.1)

Ogni voce: causa effettiva, come si riproduce, file, correzione, test. Le misure vengono da GitHub Actions
(risultati sul ramo `dati-stabilita`, cartelle `memoria/` e `prestazioni/`).

---

## F-01 · P0-01/02/03 · Crash per memoria esaurita

**Causa effettiva.** `GET /api/public/seo/{tipo}/{id}` (chiamata dalla funzione Cloudflare per ogni pagina
`/browse/...` aperta da un crawler) chiedeva a TMDB la scheda con `append_to_response=watch/providers,credits`.
La risposta completa finiva nella cache condivisa `_tmdb_cache`, che aveva un limite solo sul **numero** di voci
(4000) e nessuno sul peso. Una scheda pesa da ~34 KB (Sintel) a ~243 KB (Avengers: Endgame) di JSON; in Python
un JSON decodificato occupa circa **3,2 volte** i suoi byte (misurato: 243 KB → 784 KB). Con un titolo diverso
ogni ~2 s (log del 5/12 prima del crash delle 08:09) la memoria cresce senza fermarsi; il proxy TMDB (4000 corpi)
e la cache delle risposte (senza limite) aggiungevano peso. La sequenza osservata su Render — crescita costante,
chiusura, ripartenza da valori bassi, crash a 06:42, 07:25, 08:09 (~43 min) — è coerente con questa crescita.

**Riproduzione.** `stabilita-memoria.yml`, profilo «crawler»: 10 minuti, 4 richieste SEO/s su titoli sempre
diversi + 3 richieste/s di navigazione, stesso traffico per il codice in produzione e per il ramo.

| Codice | RSS dopo l'avvio | RSS massimo | Supera 512 MiB dopo |
|---|---|---|---|
| produzione `9e05de5` | 243–285 MiB | **874–878 MiB** (6 corse) | 15 s |
| ramo | 131–166 MiB | **208–226 MiB** (6 corse) | mai |

Prova di durata sulla versione definitiva (60 minuti, ritmo realistico): massimo 228 MiB, 0 errori, nessun riavvio (PERFORMANCE-REPORT).

**Correzione.**
- `backend/services/bounded_cache.py`: cache LRU con budget **in byte stimati**, numero massimo di voci e scadenza
  reale; le voci scadute vengono rimosse ogni minuto; una singola risposta più grande di ¼ del budget non entra.
- `server_core.fetch_tmdb_data`: cache TMDB da 48 MiB stimati (configurabile `TMDB_CACHE_MAX_MB`); nuovo parametro
  `cache=False` per le risposte che il chiamante riduce o salva altrove.
- SEO (`services/seo.py`): scheda con crediti chiesta con `cache=False`, in memoria resta solo il riepilogo (pochi KB,
  8 MiB in tutto); al massimo 4 schede elaborate insieme; 404 memorizzati a parte.
- Proxy TMDB: 24 MiB di corpi (configurabile). Cache delle risposte: 24 MiB, 1500 voci.
- Risorse grafiche e indice italiano: le schede con immagini non entrano più nella cache (il risultato è già in MongoDB).
- Controllo ogni minuto (`memory_guard_loop`): sopra 380 MiB (`MEMORY_SOFT_LIMIT_MIB`) dimezza le cache e chiama il GC.
  Non riavvia nulla.

**Test.** `tests/test_bounded_cache.py` (8 test), `tests/test_memory_stability.py` (SEO non trattiene le schede,
budget rispettato, cache SEO), job `memoria-backend` nel Quality Gate (fallisce sopra 350 MiB).

**Rischio residuo.** I budget sono stime; la prova di 60 minuti e l'osservazione di 24 ore su Render sono in
QA-REPORT. Render Free resta a 512 MiB e un'istanza.

---

## F-02 · P1-09 · Righe, ricerca e archivio lenti dopo un avvio

**Causa effettiva** (trovata con il nuovo registro delle richieste lente). All'avvio partono centinaia di verifiche
dell'indice italiano (TMDB) e la ricostruzione della home. Il filtro del catalogo (`italian_catalog.filter_available`)
attendeva la verifica di **ogni** titolo della riga, in coda dietro quelle verifiche (semaforo da 8): righe,
ricerca e archivio rispondevano in 22–27 s nei primi ~100 s, con timeout del client a 30 s.

**Correzione.** Verifica dei titoli di una riga attesa al massimo 2 s (`ITALIAN_FILTER_WAIT_SECONDS`); i titoli non
ancora verificati seguono la regola già usata quando TMDB non risponde e la verifica prosegue in background.
Corsia a bassa priorità verso TMDB per i lavori di servizio (4 posti su 16, 3 su 8 per le risorse grafiche) e un
utente non si accoda più a una richiesta identica della corsia lenta. Letture/scritture MongoDB di questi percorsi
in un thread.

Anche `/api/public/sections/data` (non più usato dal frontend ma pubblico) verificava i titoli uno alla volta:
ora in parallelo, con la stessa attesa limitata, risposta memorizzata e invalidata dalle modifiche alle sezioni.

**Test.** `test_lavori_in_background_non_bloccano_gli_utenti`; prova di memoria (latenze p95 per tipo di richiesta):
nel job `memoria-backend` del Quality Gate gli errori (timeout a 30 s) sono passati da 13 a 0.
Risultato completo nella tabella di PERFORMANCE-REPORT.

---

## F-03 · P1-05 · Eccezioni ASGI su flussi interrotti

**Causa.** `local_video_bridge.media` e il relay dei web seed (`torrent_sources`) iteravano il flusso dell'origine
senza gestire `httpx.ReadTimeout`/`RemoteProtocolError`: a risposta già iniziata l'eccezione arrivava a Starlette
(«Exception in ASGI application»). `resolve` leggeva `data["stream"]` senza controlli. La versione del bridge citata
nei log delle 04:12 (con Jackett) non esiste più dal 2.24.2.

**Correzione.** Flusso chiuso con un avviso nel log (il player riprende con una nuova richiesta Range); errori di
connessione → 502/503; risposta non valida → 502; 404 distinto da 5xx.

**Dipendenze esterne.** TMDB: timeout 10 s (connessione 4 s, pool 5 s), un nuovo tentativo, circuit breaker dopo 8
errori consecutivi (pausa 15 s, si servono le copie in cache anche scadute), coalescing protetto dalla disconnessione
del primo client (`asyncio.shield`). Proxy Cloudflare: timeout di 25 s sulle letture.

---

## F-04 · P1-08 · Proxy Cloudflare `/api`

**Cause.** (1) Durante un avvio di Render l'origine risponde con una pagina HTML («Application loading», stato 503):
il proxy la passava al frontend, che si aspetta JSON — osservato il 5/12 alle 13:37 su `/api/tmdb/...`.
(2) Senza copia di riserva una lettura poteva attendere l'origine senza limite. (3) Ogni visita a una copia scaduta
lanciava un aggiornamento in più verso Render.

**Correzione** (`frontend/functions/api/[[path]].js`): HTML 5xx → `503 JSON {code: backend_starting}` con
`Retry-After`; timeout 25 s → `503 JSON {code: backend_timeout}`; origine irraggiungibile → 503 JSON invece di
un'eccezione; un solo aggiornamento in background per indirizzo e istanza.
SEO: se TMDB non risponde il backend restituisce **503** (non 404), così la funzione non memorizza un falso «titolo
inesistente».

**Test.** `tests-node/api-proxy.test.mjs`: 4 nuovi gruppi di controlli; verificato che falliscono sul codice precedente.

---

## F-05 · P1-04 / P2-13 · Allegati dei ticket

**Causa.** Lo storage degli allegati era l'Object Storage di Emergent: su Render manca `EMERGENT_LLM_KEY`
(10 avvisi nei log del 5/12) e ogni caricamento rispondeva 502. Inoltre: tipo preso dall'intestazione del browser,
file letto tutto in RAM prima del controllo della dimensione, chiamata HTTP sincrona dentro una funzione async.

**Correzione** (`backend/support.py`): senza la chiave Emergent gli allegati vanno in **MongoDB GridFS**
(collezione `ticket_files`, stesso database, nessun servizio nuovo, immagini ≤ 5 MB); tipo riconosciuto dai byte
(PNG, JPEG, GIF, WebP); lettura a blocchi con limite (413 oltre 5 MB); scrittura in un thread; `nosniff` sul download;
503 chiaro se l'archivio non è raggiungibile. Gli allegati già salvati su Emergent restano leggibili solo con quella
chiave (503 esplicito). Permessi invariati e testati.

**Test.** `tests/test_ticket_attachments.py` (5 test).

---

## F-06 · P1-06 · Player: errori temporanei e contenuti mancanti

**Causa.** In `WatchPage.tsx` qualsiasi risposta non riuscita della libreria (anche 502/503) diventava «Nessuna fonte
video disponibile»; `fetchTorrentSources` trasformava un errore del servizio in «nessuna sorgente»; alcune risposte
arrivavano dopo il cambio di episodio.

**Correzione.** `src/utils/playbackErrors.ts` classifica: non disponibile, server irraggiungibile, timeout, accesso,
formato non supportato, errore di riproduzione, rete assente, annullato. Titolo e messaggio per ogni caso; «Riprova»
nel player quando ha senso; «Accedi» per la sessione scaduta. Tutte le risposte passano da `settle()`, che ignora
quelle di un episodio precedente. Gli errori `MediaError` del player nativo distinguono il formato non supportato.
PR #60 è superata da questa correzione sul codice attuale.

**Test.** `playbackErrors.test.ts` (Jest); `e2e/stack/player.spec.ts`: 503 → messaggio temporaneo e «Riprova» che
rilancia la richiesta; 401 → «Accedi»; 18 aperture e chiusure del player senza media attivi e con heap stabile.

---

## F-07 · P1-07 · FlixIT Studio

**Cause.** Lo stato «processing» restava finché non comparivano i metadati: se l'importatore non gira (Render) o
fallisce, per sempre. Nessuno stato di errore, annullamento disattivato durante i trasferimenti, aggiornamenti
periodici sovrapposti che cancellavano i messaggi di errore, ripresa solo con i dati del browser.

**Correzione.** Backend (`studio_dashboard.py`): stati veritieri `uploading`, `interrupted` (nessun blocco da 10 min),
`queued` (con `blocked` se l'importatore non dà segni di vita da 3 min), `analyzing`, `converting`, `verifying`,
`ready`, `failed` (con motivo). L'importatore (`local-video/importer.py`) scrive un battito a ogni ciclo e l'esito di
ogni file, e verifica che il file elaborato contenga una traccia video prima di pubblicarlo. Ripresa riconosciuta dal
server (stesso nome e dimensione). Annullabili anche i file in coda o falliti. `STUDIO_DATA_DIR` per uno spazio
persistente; su Render senza questa variabile l'elenco dichiara `persistent: false`.
Frontend (`StudioPage.tsx`): stato per file, percentuale, dati trasferiti, velocità media, tempo stimato;
annullamento durante il trasferimento; aggiornamenti in sequenza (niente sovrapposizioni, sospesi a scheda nascosta);
errori delle azioni separati da quelli del monitoraggio; avvisi per spazio non permanente e importatore fermo.

**Test.** `tests/test_studio_upload_blocks.py`: 4 nuovi test (ripresa senza browser, stati di elaborazione, fallito
annullabile, interrotto, spazio effimero). Il test esistente ora si aspetta `queued` + `blocked` invece di
`processing`: è il comportamento corretto quando l'importatore non è attivo.

**Limite.** Su Render Free il disco è effimero e non c'è ffmpeg/importatore: lo Studio lo dichiara. Vedi
KNOWN-LIMITATIONS.

---

## F-08 · P2-10 · Memoria e paginazione nel browser

**Cause** (`frontend/src/index.js`). La cache delle richieste conservava gli oggetti `Response` originali e restituiva
`clone()`: il corpo dell'originale non veniva mai letto e restava in memoria; le voci scadute non venivano tolte;
nessun limite. In home le pagine TMDB oltre la 2ª ricevevano una risposta vuota creata nel browser.

**Correzione.** `src/utils/requestMemo.js`: i byte vengono letti una volta, massimo 150 voci e 10 MiB (catalogo),
40 voci e 1 MiB (player), rimozione delle scadute, nessuna risposta di errore conservata, chi aspettava una richiesta
annullata riprova da solo. Eliminate le risposte vuote artificiali: la coda (4 richieste insieme in home) resta.

**Test.** `requestMemo.test.js` (6 test).

---

## F-09 · Sicurezza

- CORS limitato a `doveguardarlo.eu`, anteprime `*.flixit-a28.pages.dev` e localhost (configurabile `CORS_ORIGIN_REGEX`).
- Log: nascosti anche `auth=`, `jwt=` e qualsiasi JWT (`tests/test_credentials.py`).
- `/api/admin/health/details` solo superadmin (test dei permessi aggiornato).
- Controlli esistenti (credenziali, permessi, sicurezza) invariati e verdi.

---

## F-10 · Osservabilità

- `/api/health` resta il controllo leggero di Render (liveness).
- `/api/health/ready`: database (ping con timeout), TMDB (pausa del circuit breaker, chiave), memoria; risultato
  memorizzato 15 s; 503 solo se il database non risponde.
- `/api/admin/health/details` (superadmin): RSS, cache (voci, MiB stimati, hit, espulsioni), richieste TMDB in corso,
  task asyncio, ultime richieste lente, errori 5xx per percorso.
- Middleware `RequestTiming`: richieste oltre 2,5 s e 5xx registrati per percorso, senza parametri. Memoria fissa.
  È stato lui a indicare la causa di F-02.
- Errori JavaScript dei visitatori (`frontend/src/utils/errorReporting.js`, `backend/services/client_errors.py`):
  errori non gestiti e crash di rendering inviati con `sendBeacon`, al massimo 5 per pagina e senza duplicati;
  il backend tiene gli ultimi 200 eventi e un contatore per firma (300), senza IP né parametri degli indirizzi,
  con un limite di 20 al minuto per IP. Visibili in `/api/admin/health/details`.

---

## F-11 · P2-15 · Processo di pubblicazione

**Causa.** Render e Cloudflare pubblicano al push su `integrazione-webtorrent`, indipendentemente dal Quality Gate:
il 5/12 Render ha pubblicato alle 06:01, il Quality Gate è finito alle 06:04.

**Preparato sul ramo** (si attiva solo con la tua approvazione, vedi DEPLOYMENT-AND-ROLLBACK):
`render.yaml` con `autoDeployTrigger: checksPass`; job `memoria-backend` nel Quality Gate; test end-to-end del player.

---

## F-12 · P2-16 · CSS

Rimossi 11 fogli CSS che nessun file importava (2.372 righe, nessun effetto sulla build). Nei 48 fogli attivi:
3.146 `!important`, 53 selettori definiti in 3 o più file. Un consolidamento senza test visivi rischierebbe di
cambiare il design: piano in KNOWN-LIMITATIONS.
