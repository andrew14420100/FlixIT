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

**Decisione (5/12, tua approvazione)**: scollegare l'integrazione Git, **non** eliminare il Worker. Si fa dopo
la messa in sicurezza delle pubblicazioni (procedura guidata, passaggio F4): Workers & Pages → `flixit` (icona
Worker) → Settings → Build → Git repository → **Disconnect**. Il progetto Pages `flixit` e il Worker
`doveguardarlo-keepalive` non si toccano.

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
6. Solo quando la verifica ha provato che **entrambi** i servizi servono il nuovo commit nasce il file
   `monitoraggio/<commit>.inizio.json`. Da lì parte il **monitoraggio delle prime 24 ore**
   (`monitoraggio-24h.yml`, un campione ogni 30 minuti). Distingue:
   - nuova distribuzione;
   - avvio a freddo;
   - probabile crash per memoria;
   - riavvio non spiegato;
   - indisponibilità temporanea o prolungata.

   Se la verifica non arriva entro 90 minuti, è un'anomalia grave.

### Preparazione e attivazione

Passaggi esatti, uno alla volta, per Windows 11 e PowerShell: **[PROCEDURA-GUIDATA.md](PROCEDURA-GUIDATA.md)**.
In sintesi:

1. **Pausa vera**: Render Auto-Deploy **Off** (opzione documentata da Render) e Pages con le pubblicazioni
   automatiche di produzione spente. La pausa non dipende più dal controllo rosso di Workers.
2. Nessun caricamento Studio in corso.
3. **Due rulesets** su `produzione` e `prova-pubblicazione`:
   - «integrità»: cancellazione e force push bloccati, **senza eccezioni**;
   - «solo chiave»: aggiornamenti bloccati, unica eccezione **Deploy keys**.
4. **Ambiente `produzione`**:
   - tu come unico revisore;
   - bypass degli amministratori spento;
   - rami ammessi solo `integrazione-webtorrent` e `main`.
5. **Una sola chiave con scrittura**, provata dal tuo PC (`scripts/pubblicazione/prova-chiave.ps1`) e poi salvata
   solo come segreto dell'ambiente.
6. Secret `TMDB_API_KEY`; collaudi automatici (protezioni, compatibilità).
7. Render e Pages passano a `produzione` (stesso contenuto della versione online). Solo dopo la verifica tornano
   le pubblicazioni automatiche. Infine si scollega l'integrazione Git del Worker inutilizzato.
8. Solo con la tua approvazione: unione della PR, poi «Pubblica in produzione».

### Separazione dei privilegi

L'eccezione «Deploy keys» dei rulesets GitHub vale per **tutte** le chiavi del repository: nell'API l'attore
`DeployKey` non ha un identificativo, quindi non si può sceglierne una sola. Per questo:
- non esistono una chiave né un ambiente di collaudo: chiunque avesse una seconda chiave con scrittura potrebbe
  aggiornare `produzione`;
- la chiave si prova dal tuo PC sul ramo di prova, prima di essere salvata;
- `controlla_protezioni.py` fallisce se trova ambienti con nomi di collaudo.

Le eccezioni stanno in rulesets separati: «integrità» non ne ha, quindi nemmeno la chiave può forzare o cancellare
il ramo. Il controllo fallisce anche se le due cose finiscono nello stesso ruleset, o se un'eccezione è in modalità
«exempt» (che non lascia traccia nel registro).

### Chi può pubblicare

| Percorso | Bloccato da |
|---|---|
| Push dal tuo account o da altri collaboratori | ruleset «solo chiave» (gli amministratori non hanno eccezioni) |
| Token di qualunque workflow (`GITHUB_TOKEN`) | ruleset «solo chiave» (collaudo: token rifiutato) |
| Un altro workflow che chiede l'ambiente `produzione` | rami ammessi (solo `integrazione-webtorrent` e `main`) e approvazione obbligatoria; il controllo dei workflow lo vieta anche su `main` e `integrazione-webtorrent` |
| Un amministratore che salta l'approvazione | «Allow administrators to bypass» spento (verificato dal campo `can_admins_bypass`) |
| La chiave fuori dall'ambiente | segreto solo d'ambiente (collaudo: invisibile ai job senza ambiente) |
| Force push o cancellazione, anche con la chiave | ruleset «integrità», senza eccezioni |
| Render: «Manual Deploy» o Deploy Hook | **non bloccabile da GitHub**: solo tu hai accesso al pannello; il monitoraggio segnala una distribuzione Render diversa da quella verificata |
| Cloudflare Pages: caricamento diretto | richiede un token Cloudflare: nessuno è stato creato |

Il token dei workflow non può leggere due cose: l'elenco delle chiavi di deploy e i segreti per ambiente. Le
controlli tu nel pannello (passaggi D2 e D4 della procedura); il collaudo ne prova l'effetto.

## Collaudi già disponibili

- **«Collaudo della pubblicazione»** (`prova-pubblicazione.yml`, `[prova-pubblicazione]` nel messaggio): sul ramo
  `prova-pubblicazione` prova che il push di un workflow avvia Cloudflare Pages, il ritorno in sola prova, il
  ritorno vero a `9e05de5` riconosciuto per file con impronta, la verifica positiva su `9e05de5` e quella negativa
  su `f89c50a`. Va eseguito **prima** dei rulesets (usa il token dei workflow, che dopo sarà rifiutato).
- **«Collaudo delle protezioni»** (`prova-protezioni.yml`, `[prova-protezioni]`): dopo le fasi A-D della procedura,
  con le pubblicazioni automatiche spente.
- **Collaudo della chiave** (`scripts/pubblicazione/prova-chiave.ps1`): dal tuo PC, prima di salvare la chiave.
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
