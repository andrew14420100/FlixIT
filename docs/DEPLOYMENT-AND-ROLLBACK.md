# Pubblicazione e ritorno alla versione precedente

## Situazione attuale (5 dicembre 2026)

| Servizio | Ramo pubblicato | Quando pubblica |
|---|---|---|
| Render `flixit-backend` (Free, 512 MiB, Francoforte) | `integrazione-webtorrent` | a ogni push, senza attendere i controlli |
| Cloudflare Pages `flixit` | `integrazione-webtorrent` (produzione), altri rami in anteprima | a ogni push, build propria |
| Cloudflare **Workers** `flixit` (progetto distinto) | tutti i rami | build fallita su ogni commit (sotto) |

Il 5 dicembre Render ha pubblicato alle 06:01:41 e il Quality Gate è terminato alle 06:04:16: i controlli non
erano vincolanti.

## Il controllo rosso «Workers Builds: flixit»

| Dato | Valore |
|---|---|
| Primo commit con questo controllo | 2 dicembre 2026, 21:31 UTC (prima non esisteva) |
| Commit esaminati con il controllo | 200, su tutti i rami |
| Build riuscite | **0** |
| Durata di ogni build | meno di un secondo (fallisce prima di costruire qualcosa) |
| Configurazione Workers nel repository (`wrangler.toml/json`) | nessuna |

È un progetto **Cloudflare Workers** chiamato come il progetto Pages, collegato al repository il 2 dicembre
(probabilmente dal nuovo pannello unificato «Workers & Pages»). Non ha mai completato una build da Git, quindi non
può aver pubblicato nulla da Git. Il sito è servito da **Pages** (le anteprime e la produzione funzionano e il proxy
`/api` è una Pages Function).

**Non l'ho scollegato.** Mancano due prove che si vedono solo nel pannello Cloudflare, e Claude in Chrome non era
raggiungibile:
1. Workers & Pages → `flixit` (icona Worker, non Pages) → **Deployments**: nessuna versione attiva, oppure una caricata a mano?
2. Stesso progetto → **Settings → Domains & Routes**: nessun dominio o route su `doveguardarlo.eu`?

Se entrambe sono vuote il progetto è inutilizzato: **Settings → Build → Disconnect** (stacca solo Git) o
**Delete** il Worker. Il progetto Pages `flixit` **non va toccato**. Costo: zero.

Con il processo qui sotto questo controllo non blocca più le pubblicazioni, ma va comunque rimosso: tiene rosse le PR.

## Processo di pubblicazione controllata (preparato, da attivare)

Il ramo **`produzione`** è l'unico che Pages e Render pubblicano. Lo aggiorna soltanto il workflow
**«Pubblica in produzione»** (`.github/workflows/pubblica-produzione.yml`):

1. Lo avvii tu da GitHub → Actions → «Pubblica in produzione» → «Run workflow» sul ramo
   `integrazione-webtorrent`, con un motivo e la parola `PUBBLICA`.
2. Sull'**esatto commit** girano: Quality Gate completo (backend, Jest, proxy e middleware Cloudflare, build,
   memoria sotto carico, end-to-end), controllo credenziali e **compatibilità incrociata** (frontend nuovo con il
   backend in produzione e viceversa).
3. Solo se tutto è verde, `produzione` riceve un nuovo commit con il contenuto verificato e il riferimento
   all'origine (`Origine: integrazione-webtorrent@<sha>`). Nessuna cronologia viene riscritta.
4. Pages e Render pubblicano lo stesso commit. Il workflow attende che **entrambi** lo servano
   (`<meta name="dg-commit">` nel sito, campo `commit` di `/api/health`) e poi esegue i controlli di fumo.

Rispetto a «After CI Checks Pass» di Render questo processo: vale anche per Cloudflare Pages, che non sa attendere
GitHub; non dipende dal controllo Workers rosso (che con «After CI Checks Pass» bloccherebbe ogni pubblicazione);
pubblica frontend e backend dallo stesso commit; costa zero (nessun token Cloudflare, nessun servizio nuovo).

Stato: il ramo `produzione` esiste (commit `7d14cb8`, stesso contenuto di `9e05de5` in produzione).
I workflow sono sulla PR #64 e funzionano solo quando sono sul ramo predefinito (`main`).

### Da attivare con la tua conferma finale, in quest'ordine

1. Unire la PR #64 in `integrazione-webtorrent` e allineare `main` (i workflow «Run workflow» devono stare sul ramo predefinito).
   Fino al passo 3 questo pubblica ancora nel modo attuale: è la pubblicazione della 2.25.1.
2. **Cloudflare Pages** → progetto `flixit` → Settings → Builds & deployments → **Production branch: `produzione`**.
3. **Render** → flixit-backend → Settings → Build & Deploy → **Branch: `produzione`**, Auto-Deploy: **On Commit**.
   (Se il servizio è gestito dal Blueprint, `render.yaml` sul ramo contiene già queste due impostazioni.)
4. **GitHub** → Settings → Branches → regola per `produzione`: solo GitHub Actions può aggiornarlo (nessun push diretto,
   niente force push). Facoltativo ma consigliato: regola per `integrazione-webtorrent` che richiede le PR.
5. Dal passo 3 in poi ogni pubblicazione passa da «Pubblica in produzione».

Hai già approvato «After CI Checks Pass»: con il ramo `produzione` il controllo avviene prima, nel workflow, e
quell'impostazione non serve. Se preferisci tenerla in aggiunta, funziona solo dopo aver rimosso il progetto Workers.

## Compatibilità durante la distribuzione

Pages e Render finiscono la build in momenti diversi: per qualche minuto convivono versioni diverse.
Analisi delle differenze 2.25.0 → 2.25.1 e prova automatica (`compatibilita-incrociata.yml`, risultati in QA-REPORT):

| Combinazione | Cosa cambia | Esito atteso |
|---|---|---|
| Frontend nuovo + backend vecchio | `/api/public/client-errors` non esiste ancora (404 al `sendBeacon`, ignorato); nessun altro endpoint nuovo usato dal sito pubblico; lo Studio legge `importer`/`persistent` assenti (avvisi non mostrati) | funziona |
| Frontend vecchio + backend nuovo | SEO risponde 503 invece di 404 se TMDB non risponde (il middleware lo tratta come errore temporaneo); allegati ora su GridFS (stesse API); CORS ristretto (il sito usa lo stesso dominio) | funziona |
| Proxy `/api` (Pages Function) | viaggia con il frontend | — |

Nessuna migrazione di dati: il database è compatibile in entrambe le direzioni (sotto).

## Ritorno a una versione precedente

**Workflow «Torna a una versione pubblicata»** (`ritorna-versione.yml`): indichi la versione (le prime lettere del
commit di origine) e la parola `RIPRISTINA`. Accetta solo versioni pubblicate davvero su `produzione`, crea un nuovo
commit con quel contenuto (nessun force push), attende Pages e Render e ripete i controlli di fumo. Ha una modalità
«solo prova» che calcola il ritorno senza applicarlo. Gli script (`scripts/pubblicazione/`) sono stati provati in
locale: pubblicazione, ripubblicazione dello stesso contenuto (nessun commit), prova senza push, ritorno, versione
inesistente rifiutata, nuova pubblicazione dopo il ritorno, cronologia conservata.

Prima dell'attivazione del ramo `produzione` il ritorno si fa così:
- **Backend**: Render → Deploys → «Rollback» sul deploy di `9e05de5`.
- **Frontend**: Cloudflare Pages → Deployments → deploy precedente → «Rollback to this deployment».

### Dati

La 2.25.1 non cambia lo schema e non migra dati. Aggiunge soltanto la collezione GridFS `ticket_files` (solo nuovi
allegati) e, dove c'è l'importatore, la cartella `studio-status`. Dopo un ritorno alla 2.25.0 gli allegati caricati
con la 2.25.1 non si vedono (la 2.25.0 risponde 502) ma restano nel database e tornano visibili ripubblicando.
Account, abbonamenti, preferiti, cronologia e impostazioni non vengono toccati.

### Studio e video

Su Render Free il disco del servizio si azzera a ogni riavvio e a ogni pubblicazione. **Ogni video caricato finora
con lo Studio sul backend di Render è già stato perso al riavvio successivo** e una nuova pubblicazione cancella
anche ciò che fosse stato caricato dall'ultimo riavvio. La 2.25.1 **rifiuta** i caricamenti dove lo spazio non è
permanente (prima li accettava). Prima di pubblicare conviene controllare nello Studio che non ci siano caricamenti
in corso. Le soluzioni senza costi sono in BACKLOG (S-1).

## Smoke test (eseguiti in automatico da «Verifica della pubblicazione»)

```
GET https://flixit-backend.onrender.com/api/health          → 200, commit = produzione
GET https://flixit-backend.onrender.com/api/health/ready    → 200, checks.database = ok
GET https://doveguardarlo.eu/                                → 200, meta dg-commit = produzione
GET https://doveguardarlo.eu/api/public/home-bootstrap-fast  → 200
GET https://doveguardarlo.eu/api/tmdb/genre/movie/list       → 200 con generi
GET https://doveguardarlo.eu/api/public/seo/movie/603        → 200
GET https://doveguardarlo.eu/api/public/sitemap.xml          → 200, XML valido con indirizzi
GET https://doveguardarlo.eu/browse/movie/603                → 200
```

Variabili facoltative su Render (valori predefiniti già provati): `MEMORY_SOFT_LIMIT_MIB` (380),
`TMDB_CACHE_MAX_MB` (48), `TMDB_PROXY_CACHE_MAX_MB` (24), `RESPONSE_CACHE_MAX_MB` (24),
`ITALIAN_FILTER_WAIT_SECONDS` (2), `CORS_ORIGIN_REGEX`, `STUDIO_DATA_DIR`.
