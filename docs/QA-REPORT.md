# Collaudo

Ramo `stability-experience-update`, PR #64 (bozza). Ultimo Quality Gate completo e verde: run 47527912854.

## Riepilogo

| Voce | Numero |
|---|---|
| Problemi individuati | 19 (STABILITY-AUDIT) |
| Corretti | 15 |
| Corretti in parte, resto con piano | 2 (P2-16 CSS: file morti rimossi, consolidamento da fare; P2-17: 9 errori ignorati corretti, 33 residui) |
| Preparati, da attivare con la tua autorizzazione | 1 (P2-15, pubblicazione vincolata ai controlli) |
| Limite dell'infrastruttura, documentato e mostrato nell'interfaccia | 1 (P2-19, Studio su Render) |
| Regressioni trovate durante il lavoro | 3, tutte corrette prima della consegna (sotto) |

## Test automatici

| Suite | Prima (`9e05de5`) | Dopo | Esito |
|---|---|---|---|
| Backend pytest con MongoDB reale | 109 | **135** (+26) | 135 superati |
| Frontend Jest | 49 (6 file) | **63** (+14, 9 file) | 63 superati |
| Middleware Cloudflare | 8 controlli | 8 | superati |
| Proxy `/api` Cloudflare | — | +4 gruppi | superati; i nuovi falliscono sul codice precedente |
| Server locale | 8 controlli | 8 | superati |
| End-to-end Playwright (stack completo) | 5 | **8** (+3) | 8 superati |
| Credenziali nel repository e nella build | — | — | nessuna (578 file, 106 file di build) |
| Memoria sotto carico (Quality Gate, 4 min) | — | nuovo | RSS max 188 MiB, 0 errori |

Nuovi test: `test_bounded_cache.py` (8), `test_memory_stability.py` (8: SEO senza schede in memoria, cache SEO,
404 contro TMDB irraggiungibile, budget in byte, readiness, dettagli solo superadmin, corsia a bassa priorità,
errori del browser), `test_ticket_attachments.py` (5), `test_studio_upload_blocks.py` (+4), `test_credentials.py`
(+1), `playbackErrors.test.ts` (6), `requestMemo.test.js` (6), `errorReporting.test.js` (2),
`e2e/stack/player.spec.ts` (3).

Test esistente modificato: `test_studio_upload_blocks.py::test_larger_chunks_and_resume` ora si aspetta `queued`
con `blocked: true` invece di `processing` dopo un caricamento senza importatore attivo. È il comportamento
richiesto (non confondere il caricamento completato con il video pronto), non un adattamento per far passare il test.

## Prove di durata, carico e resilienza (CI isolata)

| Prova | Esito |
|---|---|
| 60 minuti a ritmo realistico | nessun riavvio, nessun 5xx, RSS max 228 MiB (8 timeout di `/sections/data` nei primi 3 minuti, corretti dopo) |
| Carico crescente 2 → 35 richieste/s e ritorno (versione finale) | 0 errori, RSS max 228 MiB, recupero immediato; saturazione non raggiunta sulla macchina di CI |
| Confronto 10 minuti con la produzione (versione finale) | produzione 875 MiB e 16 timeout; ramo 209 MiB e 0 errori |
| TMDB irraggiungibile | SEO 503 con Retry-After (non 404); circuit breaker; copie in cache servite (test) |
| Backend in avvio dietro Cloudflare | 503 JSON `backend_starting` invece della pagina HTML (test del proxy) |
| Backend irraggiungibile / timeout | 503 JSON, nessuna eccezione della funzione (test del proxy) |
| Server video 503 / sessione scaduta | messaggio temporaneo con «Riprova» / «Accesso richiesto» con «Accedi» (e2e) |
| Cambio episodio durante la risoluzione | le risposte precedenti vengono ignorate (`settle`) — verificato nel codice, non con un test dedicato |
| Chiusure ripetute del player | 18 aperture e chiusure: nessun iframe o media attivo, heap stabile entro 8 MiB (e2e) |
| File allegato non valido o troppo grande | 400 / 413 (test) |
| Caricamento Studio interrotto | stato «interrotto», ripresa senza dati del browser, annullabile (test) |
| Database non raggiungibile | `/api/health/ready` → 503 `unavailable` (logica testata solo nel caso positivo) |

## Regressioni trovate durante il lavoro

1. La prima versione della corsia a bassa priorità peggiorava le latenze dopo l'avvio (122 timeout invece di 4):
   gli utenti si accodavano alle verifiche lente. Trovata dalla prova di memoria, corretta con l'attesa limitata (F-02).
2. Il pulsante «Accedi» del player non compariva (condizione su un campo inesistente). Trovato dal test end-to-end.
3. Il test Jest nuovo bloccava la build TypeScript (`describe` senza tipi). Trovato dal Quality Gate.

## Cosa resta da verificare

- **24 ore in produzione** dopo la pubblicazione: RSS da `/api/admin/health/details` e metriche di Render, nessun
  riavvio. Non dichiarato superato.
- Dispositivi reali (COMPATIBILITY-REPORT).
- Collaudo manuale del pannello e dei percorsi utente in produzione (KNOWN-LIMITATIONS).
