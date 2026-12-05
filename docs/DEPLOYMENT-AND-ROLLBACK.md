# Pubblicazione e ritorno alla versione precedente

## Come funziona oggi

| Servizio | Ramo | Quando pubblica |
|---|---|---|
| Render `flixit-backend` (Free, 512 MiB, Francoforte) | `integrazione-webtorrent` | a ogni push, senza attendere i controlli |
| Cloudflare Pages `flixit` | `integrazione-webtorrent` (produzione), altri rami in anteprima | a ogni push, build propria |
| GitHub Actions | push su `main`/`integrazione-webtorrent` e PR | Quality Gate, credenziali, (sul ramo di lavoro) memoria e prestazioni |

Il 5 dicembre Render ha pubblicato alle 06:01:41 e il Quality Gate è terminato alle 06:04:16: i controlli non
erano vincolanti.

## Processo proposto

1. Lavoro su un ramo dedicato, PR verso `integrazione-webtorrent`.
2. Sulla PR girano: controllo credenziali; Quality Gate (`backend-tests` con MongoDB vero, `frontend-tests` con
   Jest, test del middleware e del proxy Cloudflare, build di produzione, ricerca di credenziali nella build;
   **`memoria-backend`**, 4 minuti di carico con limite 350 MiB; `e2e-stack` con Playwright sullo stack completo).
3. Sul ramo di stabilizzazione, a richiesta: prova di memoria di 10 minuti contro il codice in produzione e prova di
   durata di 60 minuti (`[durata]` nel messaggio del commit); Lighthouse produzione/anteprima (`[prestazioni]`).
4. Revisione dei risultati (ramo `dati-stabilita`) e approvazione del proprietario.
5. Unione nella PR. **Render pubblica solo quando tutti i controlli del commit sono verdi** (vedi sotto).
6. Smoke test di produzione (elenco qui sotto).
7. Osservazione: `/api/health/ready` e `/api/admin/health/details`, metriche di Render per 24 ore.

## Da attivare con la tua autorizzazione

Queste modifiche toccano la configurazione di produzione e non sono state applicate.

1. **Render → flixit-backend → Settings → Build & Deploy → Auto-Deploy: «After CI Checks Pass»**.
   `render.yaml` sul ramo contiene già `autoDeployTrigger: checksPass`, ma vale solo se il servizio è gestito dal
   Blueprint. Con questa impostazione Render non pubblica se un controllo fallisce o se non ne trova nessuno.
2. **GitHub → Settings → Branches → regola per `integrazione-webtorrent`**: richiedere i controlli
   «backend-tests», «frontend-tests», «memoria-backend», «e2e-stack», «Controllo credenziali» prima dell'unione.
3. **Cloudflare Pages** non attende GitHub. Due possibilità senza costi:
   - lasciare la pubblicazione automatica (il frontend è statico e il rollback è immediato dal pannello), oppure
   - disattivare le pubblicazioni automatiche di produzione e pubblicare con `wrangler pages deploy` da un job
     GitHub che parte dopo il Quality Gate (serve un token API Cloudflare come secret del repository).
4. Variabili su Render, facoltative: `MEMORY_SOFT_LIMIT_MIB` (predefinito 380), `TMDB_CACHE_MAX_MB` (48),
   `TMDB_PROXY_CACHE_MAX_MB` (24), `RESPONSE_CACHE_MAX_MB` (24), `ITALIAN_FILTER_WAIT_SECONDS` (2),
   `CORS_ORIGIN_REGEX`. I valori predefiniti sono quelli provati.

## Smoke test dopo la pubblicazione

Senza credenziali e senza scritture:

```
GET https://flixit-backend.onrender.com/api/health          → 200 healthy
GET https://flixit-backend.onrender.com/api/health/ready    → 200, checks.database = ok
GET https://doveguardarlo.eu/                                → 200, meta dg-rev del commit
GET https://doveguardarlo.eu/api/public/home-bootstrap-fast  → 200, righe presenti
GET https://doveguardarlo.eu/api/tmdb/genre/movie/list       → 200
GET https://doveguardarlo.eu/api/public/seo/movie/603        → 200 con titolo
GET https://doveguardarlo.eu/api/public/sitemap.xml          → 200, XML valido
```

Con l'account superadmin: `/api/admin/health/details` (RSS, cache, richieste lente), apertura di Studio,
apertura di un ticket con un'immagine.

## Ritorno alla versione precedente

La 2.25.1 non cambia lo schema del database e non migra dati. Aggiunge soltanto:
la collezione GridFS `ticket_files` (solo nuovi allegati) e la cartella `studio-status` dell'importatore.

- **Backend**: Render → Deploys → «Rollback» sul deploy di `9e05de5`. Oppure, da Git, un commit di ripristino
  sul ramo (non riscrivere la cronologia): `git revert -m 1 <merge della PR #64>` e push.
- **Frontend**: Cloudflare Pages → Deployments → deploy precedente → «Rollback to this deployment».
- Allegati caricati con la 2.25.1 in GridFS: dopo un rollback la 2.25.0 non sa leggerli (risponde 502).
  Restano nel database e tornano visibili ripubblicando la 2.25.1.
