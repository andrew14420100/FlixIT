# Audit di stabilità — 5 dicembre 2026

Ramo: `stability-experience-update` (PR #64, bozza). Base misurata: commit in produzione
`9e05de5` (merge della PR #63) su `integrazione-webtorrent`, lo stesso indicato dall'audit preliminare.

## Stato del repository all'inizio

| Elemento | Stato |
|---|---|
| `integrazione-webtorrent` (Render + Cloudflare) | `9e05de5` = 2.25.0 (`f89c50a`) + PR #61 e #63 (Studio MP4/MKV) |
| `main` | `f89c50a` |
| PR #60 (errori del player) | aperta, basata su un codice precedente alla 2.25.0: l'intento è stato ripreso sul codice attuale (vedi STABILITY-FIXES, F-06) invece di unirla |
| PR #61, #63 (Studio) | unite il 5/12 alle 04:49 e 04:59 |
| PR #62 (verifica residui) | aperta, solo test; risultati in COMPATIBILITY-REPORT |
| PR #53 | aperta dal 2/12, non toccata |

## Come sono stati riprodotti i problemi

L'ambiente di lavoro non raggiunge Render, il sito pubblico né TMDB dalla shell. Tutto ciò che
richiede esecuzione è stato eseguito in **GitHub Actions**, in ambienti isolati:

- **Prova di memoria** (`backend/tools/stress/`, workflow `stabilita-memoria.yml` e job `memoria-backend`
  del Quality Gate): backend avviato come su Render (uvicorn, un worker, Python 3.11.9), MongoDB 7 di prova,
  **TMDB finto** che risponde con JSON della stessa forma di TMDB. Le dimensioni sono tarate su tre risposte
  reali lette il 5/12 attraverso il proxy del sito: Sintel 34 KB, Il Trono di Spade 48 KB,
  Avengers: Endgame 243 KB (103 attori, 615 tecnici). Traffico: SEO su titoli sempre diversi (come i crawler
  dei log) più navigazione (home, righe, ricerca, schede, trailer, archivio). RSS campionato ogni 5 s.
- **Test d'integrazione** con l'app FastAPI reale e MongoDB (job `backend-tests`).
- **Test del proxy Cloudflare** (`frontend/tests-node/api-proxy.test.mjs`) con una cache di Workers simulata.
- **End-to-end** Playwright sullo stack locale completo (job `e2e-stack`).
- **Lighthouse** sulla produzione e sull'anteprima Cloudflare del ramo (workflow `stabilita-prestazioni.yml`).

Nessun carico è stato inviato al sito pubblico o a Render. Le sole richieste verso la produzione sono state:
tre letture del proxy TMDB per tarare le dimensioni, due letture di `/api/health` e le pagine aperte
da Lighthouse (3 corse per pagina).

## Problemi individuati

Gravità: P0 blocca il servizio, P1 errore visibile o perdita di funzione, P2 degrado o rischio.

| ID | Gravità | Problema | Stato |
|---|---|---|---|
| P0-01 | P0 | Crash per memoria esaurita su Render (512 MiB) | corretto, misurato |
| P0-02 | P0 | Cache senza limite di peso (TMDB 4000 risposte complete, proxy 4000, risposte senza limite, SEO 5000) | corretto |
| P0-03 | P0 | Richieste SEO dei crawler: ogni titolo lasciava in RAM la scheda con tutti i crediti | corretto |
| P1-04 | P1 | Allegati dei ticket: senza `EMERGENT_LLM_KEY` ogni caricamento rispondeva 502 | corretto (GridFS) |
| P1-05 | P1 | Eccezioni ASGI non gestite su flussi video interrotti (`ReadTimeout`) | corretto |
| P1-06 | P1 | Player: errori temporanei mostrati come «contenuto mancante» | corretto |
| P1-07 | P1 | Studio: «Elaborazione» infinita, nessuno stato di errore, annullamento disattivato | corretto |
| P1-08 | P1 | Proxy Cloudflare: pagina HTML di Render in avvio restituita a `/api` (503 HTML), letture senza timeout | corretto |
| P1-09 | P1 | Dopo un avvio righe, ricerca e archivio attendevano fino a 27 s | corretto, misurato |
| P2-10 | P2 | `index.js`: cache del browser senza limite, corpi trattenuti dai `clone()`, pagine oltre la 2ª sostituite da risposte vuote in home | corretto |
| P2-11 | P2 | CORS: qualsiasi origine con credenziali | corretto |
| P2-12 | P2 | Token `?auth=` degli allegati in chiaro nei log di accesso | corretto |
| P2-13 | P2 | Allegati: tipo dichiarato dal browser, file letto tutto in memoria, scrittura sincrona nel ciclo degli eventi | corretto |
| P2-14 | P2 | Letture/scritture MongoDB sincrone dentro funzioni async (risorse grafiche, indice italiano) | corretto nei percorsi caldi |
| P2-15 | P2 | Pubblicazione non vincolata ai test (Render pubblica prima del Quality Gate) | preparato, richiede la tua autorizzazione |
| P2-16 | P2 | 11 fogli CSS non importati da nessun file; 3.146 `!important` nei 48 fogli attivi | file morti rimossi; consolidamento documentato |
| P2-17 | P2 | `except Exception: pass` in 40+ punti | corretti nei lavori in background della home e nei moduli toccati; elenco residuo in KNOWN-LIMITATIONS |
| P2-18 | P2 | `/api/health` non distingue processo, database e dipendenze | corretto (`/api/health/ready`) |
| P2-19 | P2 | Studio su Render: disco effimero e nessun importatore | limite documentato e mostrato nell'interfaccia |

Dettagli, cause e test: [STABILITY-FIXES.md](STABILITY-FIXES.md).
