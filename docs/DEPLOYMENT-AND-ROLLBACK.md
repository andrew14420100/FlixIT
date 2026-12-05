# Pubblicazione e ritorno alla versione precedente

## Situazione attuale (5 dicembre 2026, sera)

| Servizio | Ramo pubblicato | Quando pubblica |
|---|---|---|
| Render `flixit-backend` (Free, 512 MiB, Francoforte) | `integrazione-webtorrent` | a ogni push («On Commit»), senza attendere i controlli |
| Cloudflare Pages `flixit` | `integrazione-webtorrent` (produzione), altri rami in anteprima | a ogni push, build propria |
| Cloudflare **Workers** `flixit` (progetto distinto) | nessuno | build fallita su ogni commit (sotto) |

In produzione c'è `9e05de5`. Il ramo `produzione` esiste (`7d14cb8`, stesso contenuto di `9e05de5`) ma nessun
servizio lo pubblica ancora. Studio: `GET /api/admin/studio/v1/jobs` in produzione → 0 lavori, ~66 GB liberi
(5/12, ~20:15 UTC).

## Il progetto Cloudflare Workers «flixit»: inutilizzato (verificato)

Verifica in sola lettura nel pannello Cloudflare, 5 dicembre 2026:

| Prova | Esito |
|---|---|
| Domini personalizzati | 0 |
| Route | nessuna |
| Sottodominio `flixit.andcolaz13.workers.dev` | disattivato |
| Versione attiva | una, caricata 3 giorni prima, 0 richieste/s |
| Invocazioni negli ultimi 7 giorni | **0** (errori 0) |
| Build da Git | tutte «Non riuscito», dalla prima (2/12/2026 20:10 UTC) |

Nessun visitatore può raggiungerlo e non ha mai pubblicato nulla da Git. Il sito è servito da **Pages**
(il proxy `/api` è una Pages Function). Il Worker separato **`doveguardarlo-keepalive` è un'altra cosa e non va
toccato**.

**Non è stato scollegato né eliminato**: serve la tua approvazione. Con il processo qui sotto il controllo rosso
non blocca più le pubblicazioni, ma tiene rosse le PR. Rimozione a costo zero: Workers & Pages → `flixit` (icona
Worker) → Settings → Build → **Disconnect** (stacca solo Git) oppure **Delete**. Il progetto Pages `flixit` non va
toccato.

## Processo di pubblicazione controllata (preparato, da attivare)

Il ramo **`produzione`** diventa l'unico che Pages e Render pubblicano.

1. Avvii tu GitHub → Actions → **«Pubblica in produzione»** → «Run workflow» sul ramo `integrazione-webtorrent`,
   con un motivo (una riga, 5-200 caratteri) e la parola `PUBBLICA`. Gli input arrivano agli script solo come
   variabili d'ambiente e vengono validati.
2. Prima di tutto il workflow controlla, via API, che `produzione` abbia davvero le regole del ruleset
   (cancellazione, force push e aggiornamenti bloccati) e che l'ambiente `produzione` abbia te come revisore
   obbligatorio. Se manca qualcosa si ferma.
3. Sull'**esatto commit** girano: Quality Gate completo, controllo credenziali e **compatibilità incrociata**
   (frontend nuovo con backend in produzione e viceversa; falliscono con qualunque 5xx e con test saltati).
4. Il job di pubblicazione resta **in attesa della tua approvazione** (ambiente `produzione`). Solo dopo
   l'approvazione riceve la **chiave di pubblicazione** (segreto dell'ambiente) e crea su `produzione` un nuovo
   commit con il contenuto verificato e la riga `Origine: integrazione-webtorrent@<sha>`. Nessuna cronologia
   riscritta. Il token ordinario dei workflow non può scrivere su `produzione`.
5. **Verifica della pubblicazione** (`scripts/pubblicazione/verifica_distribuzione.py`, fino a 40 minuti):
   - Pages: il controllo «Cloudflare Pages» del nuovo commit è riuscito e `doveguardarlo.eu` serve **gli stessi
     file JS/CSS con impronta** della build di quel commit (vale anche per versioni senza identificativo);
   - Render: esiste una distribuzione di `render[bot]` per quel commit, riuscita, e nessuna più recente di un altro
     commit; se la versione espone `commit` in `/api/health`, deve coincidere;
   - poi i controlli di fumo. Se Pages o Render non reagiscono, il workflow fallisce: è anche la prova, alla prima
     pubblicazione reale, che il push del workflow avvia Render.
6. Da quel momento il **monitoraggio delle prime 24 ore** (`monitoraggio-24h.yml`) campiona ogni 30 minuti.

### Preparazione una tantum (azioni tue, gratuite)

Le API di scrittura di GitHub e le modifiche ai pannelli non sono disponibili da qui: questi passi li fai tu.

1. **Chiave di pubblicazione** (sul tuo computer): `ssh-keygen -t ed25519 -N "" -C pubblicazione-doveguardarlo -f chiave-pubblicazione`.
   - GitHub → Settings → **Deploy keys** → Add: incolla `chiave-pubblicazione.pub`, spunta **Allow write access**.
   - La chiave privata va **solo** nei due ambienti del passo 2 come segreto `PUBBLICAZIONE_DEPLOY_KEY`, mai come
     segreto del repository. Poi cancella il file locale.
2. **Ambienti** (Settings → Environments):
   - `produzione`: Required reviewers = `andrew14420100`, «Prevent self-review» **non** spuntato (sei l'unico
     revisore); Deployment branches = Selected → `integrazione-webtorrent`, `main`; segreto `PUBBLICAZIONE_DEPLOY_KEY`.
   - `collaudo-pubblicazione`: stessi revisore e segreto; Deployment branches → `stability-experience-update`.
     Serve solo al collaudo delle protezioni; lo elimini dopo.
3. **Rulesets** (Settings → Rules → Rulesets → New branch ruleset), entrambi «Active», target
   `produzione` e `prova-pubblicazione`:
   - «pubblicazione-integrita»: **Restrict deletions**, **Block force pushes**. Bypass list **vuota**.
   - «pubblicazione-solo-workflow»: **Restrict updates**. Bypass list: **Deploy keys** (sempre).
   Nessuno, nemmeno tu da amministratore, aggiorna `produzione` a mano; la chiave (che esiste solo dopo
   l'approvazione) può solo aggiungere commit; nessuno può forzare o cancellare il ramo.
4. **Secret `TMDB_API_KEY`** (Settings → Secrets → Actions): serve alla compatibilità incrociata.

### Ordine di attivazione (con la tua conferma finale)

Render oggi pubblica `integrazione-webtorrent` a ogni push: unire la PR prima di cambiare ramo pubblicherebbe la
2.25.1 con il vecchio sistema. Quindi:

1. **Pausa di Render**: Settings → Build & Deploy → Auto-Deploy → **After CI Checks Pass**. Con il controllo
   Workers rosso nessun commit lo supera: equivale a una pausa (non esiste «Off» nel pannello). Per questo il
   progetto Workers va rimosso solo **dopo** il passo 5.
2. **Pausa di Pages**: Settings → Builds & deployments → Production branch → **disattiva le distribuzioni
   automatiche** del ramo di produzione.
3. **Nessun caricamento Studio in corso**: pannello Studio, oppure `GET /api/admin/studio/v1/jobs` = 0 lavori attivi.
4. Preparazione una tantum (sopra) e **collaudo delle protezioni**: push su `stability-experience-update` con
   `[prova-protezioni]` nel messaggio, approvazione del job → il token dei workflow viene rifiutato, la chiave
   aggiorna, force push e cancellazione rifiutati.
5. **Render** → Branch: `produzione`. Il contenuto è identico a quello in produzione: al massimo un riavvio
   dello stesso codice. **Pages** → Production branch: `produzione`. Poi riattiva i due automatismi
   (Render: «On Commit»; Pages: distribuzioni automatiche attive). Da qui pubblicano solo commit di `produzione`.
6. Unire la PR #64 in `integrazione-webtorrent` e allineare `main` (i workflow manuali e la pianificazione del
   monitoraggio funzionano solo dal ramo predefinito). Nessuna pubblicazione parte.
7. «Pubblica in produzione» da `integrazione-webtorrent`, approvazione, verifica automatica, monitoraggio 24 ore.

## Collaudi già disponibili

- **«Collaudo della pubblicazione»** (`prova-pubblicazione.yml`, `[prova-pubblicazione]` nel messaggio): sul ramo
  `prova-pubblicazione` prova che il push di un workflow avvia Cloudflare Pages, il ritorno in sola prova, il
  ritorno vero a `9e05de5` riconosciuto per file con impronta, la verifica positiva su `9e05de5` e quella negativa
  su `f89c50a`. Va eseguito **prima** dei rulesets (usa il token dei workflow, che dopo sarà rifiutato).
- **«Collaudo delle protezioni»** (`prova-protezioni.yml`, `[prova-protezioni]`): dopo la preparazione una tantum.
- **«Torna a una versione pubblicata»** con «Solo prova»: calcola il ritorno su `produzione` senza spingerlo e
  controlla che il ramo non si sia mosso; non richiede approvazione. Disponibile quando il file è su `main`.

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
commit di origine) e la parola `RIPRISTINA`. Accetta solo versioni pubblicate davvero su `produzione`, chiede la tua
approvazione, crea un nuovo commit con quel contenuto (nessun force push) e lo verifica come una pubblicazione:
nessuna attesa fissa, ma il confronto dei file serviti con la build di Pages di quel commit e la distribuzione di
Render per quel commit. La modalità «solo prova» calcola il ritorno senza applicarlo. Gli script (`scripts/pubblicazione/`) sono stati provati in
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
