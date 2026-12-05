# Procedura guidata: messa in sicurezza della pubblicazione

Per Windows 11 con PowerShell. Un passaggio alla volta: alla fine di ogni passaggio c'è **«Fatto quando»**.
Se qualcosa non corrisponde, fermati e scrivimi che cosa vedi. Tutto è gratuito.

Fino alla fase G **non viene pubblicato nulla**: il sito resta su `9e05de5`.
Merge della PR e pubblicazione (fasi G e H) solo con la tua approvazione esplicita, in un secondo momento.

Cosa ti serve: Git for Windows (comprende `ssh`), il browser con l'accesso a GitHub, Render e Cloudflare.

---

## Fase A — Fermare le pubblicazioni automatiche

### A1. Render: Auto-Deploy «Off»
1. dashboard.render.com → servizio **flixit-backend** → **Settings** → sezione **Build & Deploy**.
2. **Auto-Deploy** → scegli **Off** → salva.
3. Nella stessa sezione guarda **Deploy Hook**. Se esiste un indirizzo, annotalo solo come «presente» (non
   scriverlo a me). Chi conosce quell'indirizzo può avviare una pubblicazione: ne parliamo dopo, non
   rigenerarlo adesso.

**Fatto quando**: Auto-Deploy mostra «Off».

### A2. Cloudflare Pages: niente pubblicazioni automatiche di produzione
1. dash.cloudflare.com → **Workers & Pages** → progetto **flixit** con l'icona di **Pages** (non quello Worker).
2. **Settings** → **Build** → **Branch control**.
3. Disattiva **Enable automatic production branch deployments** → **Save**.
   Non cambiare ancora il ramo di produzione.

**Fatto quando**: l'interruttore risulta spento dopo aver ricaricato la pagina.

### A3. Studio: nessun caricamento in corso
Pannello admin del sito → **Studio** → lista dei lavori.

**Fatto quando**: nessun lavoro è «in corso», «in coda» o «in caricamento».

---

## Fase B — Regole sui rami (GitHub)

Repository **andrew14420100/FlixIT** → **Settings** → **Rules** → **Rulesets** → **New ruleset** →
**New branch ruleset**. Ne crei **due**. Attenzione: il secondo ruleset parte con «Restrict deletions» e «Block
force pushes» già spuntati e vanno **tolti**.

### B1. Ruleset «pubblicazione-integrita»
- **Ruleset Name**: `pubblicazione-integrita`
- **Enforcement status**: **Active**
- **Bypass list**: **vuota** (non aggiungere nulla, nemmeno «Repository admin»)
- **Target branches** → **Add target** → **Include by pattern**: `produzione`; di nuovo **Include by pattern**:
  `prova-pubblicazione`
- **Branch rules**: spunta **solo** **Restrict deletions** e **Block force pushes**
- **Create**

### B2. Ruleset «pubblicazione-solo-chiave»
- **Ruleset Name**: `pubblicazione-solo-chiave`
- **Enforcement status**: **Active**
- **Bypass list** → **Add bypass** → **Deploy keys** (resta su «Always»: per le chiavi non esistono altre modalità)
- **Target branches**: gli stessi due pattern, `produzione` e `prova-pubblicazione`
- **Branch rules**: spunta **solo** **Restrict updates**. **Togli** la spunta da «Restrict deletions» e «Block
  force pushes»: sono già nel primo ruleset, che non ha eccezioni. Se restassero qui, la chiave potrebbe aggirarle.
- **Create**

Perché due: l'eccezione «Deploy keys» vale per **tutte** le chiavi del repository (GitHub non permette di
sceglierne una), e un'eccezione vale per tutte le regole del suo ruleset. Separandole, la chiave può solo
aggiungere commit, mentre nessuno può forzare o cancellare il ramo.

**Fatto quando**: nella lista ci sono i due rulesets, entrambi **Active**.

---

## Fase C — Ambiente con la tua approvazione

**Settings** → **Environments** → **New environment** → nome `produzione` → **Configure environment**.

1. **Required reviewers**: spunta, aggiungi **andrew14420100** (solo te).
2. **Prevent self-review**: **non** spuntare. Sei l'unico revisore: se lo spunti non potresti approvare le
   pubblicazioni che avvii tu.
3. **Allow administrators to bypass configured protection rules**: **togli la spunta** (di serie è attiva e
   permetterebbe di saltare l'approvazione).
4. **Save protection rules**.
5. **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch or tag rule** →
   Ref type **Branch** → `integrazione-webtorrent` → **Add rule**. Ripeti con `main`. Nessun asterisco.
6. Per ora non aggiungere segreti.

Se nella lista degli ambienti esiste `collaudo-pubblicazione`, eliminalo: la chiave deve stare in un solo ambiente.
L'ambiente «integrazione-webtorrent - flixit-backend» lo crea Render e resta.

**Fatto quando**: l'ambiente `produzione` mostra 1 revisore e 2 rami ammessi.

---

## Fase D — Chiave di pubblicazione

### D1. Crea la chiave (PowerShell)
```powershell
New-Item -ItemType Directory -Force "$HOME\dg-chiave" | Out-Null
Set-Location "$HOME\dg-chiave"
ssh-keygen -t ed25519 -C "pubblicazione-doveguardarlo" -f .\chiave-pubblicazione
```
Quando chiede la passphrase premi **Invio** due volte (senza passphrase: la userà il workflow).

**Fatto quando**: `Get-ChildItem` mostra `chiave-pubblicazione` e `chiave-pubblicazione.pub`.

### D2. Aggiungi la parte pubblica a GitHub
```powershell
Get-Content .\chiave-pubblicazione.pub | Set-Clipboard
```
**Settings** → **Deploy keys** → **Add deploy key** → Title `pubblicazione` → incolla nel campo **Key** →
spunta **Allow write access** → **Add key**.

**Fatto quando**: in **Deploy keys** c'è **una sola** chiave con scrittura («Read/write»): questa. Se ce ne sono
altre con scrittura, scrivimelo prima di proseguire: l'eccezione del ruleset varrebbe anche per loro.

### D3. Collaudo della chiave dal tuo PC
```powershell
Invoke-WebRequest "https://raw.githubusercontent.com/andrew14420100/FlixIT/stability-experience-update/scripts/pubblicazione/prova-chiave.ps1" -OutFile .\prova-chiave.ps1
powershell -ExecutionPolicy Bypass -File .\prova-chiave.ps1 -Chiave .\chiave-pubblicazione
```
Lavora solo sul ramo di prova. All'ultima prova Git può chiederti di accedere a GitHub nel browser: è il tuo
account, che deve essere **rifiutato**.

**Fatto quando**: la tabella finale mostra 4 righe «OK»:
| Prova | Atteso |
|---|---|
| chiave: nuovo commit | riesce |
| chiave: force push | rifiutato |
| chiave: cancellazione del ramo | rifiutato |
| tuo account: nuovo commit | rifiutato |

Copiami la tabella: non contiene segreti.

### D4. La parte privata va solo nell'ambiente, poi si cancella
```powershell
Get-Content .\chiave-pubblicazione -Raw | Set-Clipboard
```
**Settings** → **Environments** → **produzione** → **Environment secrets** → **Add environment secret** →
nome `PUBBLICAZIONE_DEPLOY_KEY` → incolla → **Add secret**.
**Non** metterla in «Settings → Secrets and variables → Actions → Repository secrets».

Poi:
```powershell
Set-Clipboard -Value " "
Set-Location $HOME
Remove-Item -Recurse -Force "$HOME\dg-chiave"
```
**Fatto quando**: l'ambiente `produzione` mostra il segreto e la cartella `dg-chiave` non esiste più.

### D5. Chiave TMDB per le prove
Render → flixit-backend → **Environment** → copia il valore di `TMDB_API_KEY` (non scriverlo a me).
GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** → nome
`TMDB_API_KEY` → incolla → **Add secret**. Poi `Set-Clipboard -Value " "`.

**Fatto quando**: `TMDB_API_KEY` compare tra i Repository secrets.

---

## Fase E — Collaudi automatici (li avvio io)

Dimmi «fasi A-D fatte». Avvio:
1. **Collaudo delle protezioni**. Controlla rulesets, eccezioni, ambiente, rami ammessi, bypass degli
   amministratori e workflow di `main` e `integrazione-webtorrent`. Poi prova che il token dei workflow non
   aggiorna né cancella i rami protetti, che la chiave non è visibile senza ambiente e che un job che chiede
   l'ambiente da un ramo non ammesso viene respinto.
   Un job rosso, «ambiente-da-ramo-non-ammesso», è **voluto**: conta il job «esito». **Se ti arriva una
   richiesta di approvazione, rifiutala** e scrivimelo: vorrebbe dire che i rami ammessi sono sbagliati.
2. **Compatibilità frontend/backend** con la chiave TMDB: deve finire con 0 risposte 5xx, 0 test saltati e
   0 test instabili.

Si prosegue solo se entrambi sono verdi.

---

## Fase F — Passaggio al ramo `produzione` (ancora nessuna pubblicazione)

`produzione` ha lo stesso contenuto della versione online (`9e05de5`).

### F1. Render
**Settings** → **Build & Deploy** → **Branch** → `produzione` → salva. **Auto-Deploy resta su Off** per ora.
Non premere «Manual Deploy».

### F2. Cloudflare Pages
**Settings** → **Build** → **Branch control** → **Production branch** → `produzione` → **Save**.
L'interruttore delle pubblicazioni automatiche resta spento per ora.

### F3. Riattivazione
Quando ti confermo che sito e backend servono ancora `9e05de5` (lo verifico io):
- Render → **Auto-Deploy** → **On Commit**;
- Pages → **Enable automatic production branch deployments** → acceso → **Save**.

Da qui solo un nuovo commit su `produzione`, cioè il workflow approvato da te, può pubblicare.

**Fatto quando**: ti confermo che nessuna distribuzione è partita e che il sito serve gli stessi file.

---

### F4. Scollegare il Worker inutilizzato (approvato da te)

dash.cloudflare.com → **Workers & Pages** → **flixit** con l'icona **Worker** → **Settings** → **Build** (o
**Builds**) → **Git repository** → **Disconnect** → conferma. **Non** usare «Delete».

Non toccare il progetto Pages `flixit` né il Worker `doveguardarlo-keepalive`.

**Fatto quando**: sul commit successivo della PR non compare più il controllo «Workers Builds: flixit»
(lo verifico io).

---

## Fase G — Unione della PR (solo con la tua approvazione esplicita, in un secondo momento)
Unione della PR #64 in `integrazione-webtorrent` e allineamento di `main`. I workflow manuali e il monitoraggio
funzionano solo dal ramo predefinito. Con Render e Pages su `produzione`, l'unione non pubblica nulla.

## Fase H — Prima pubblicazione (solo con la tua approvazione esplicita)
GitHub → **Actions** → **Pubblica in produzione** → **Run workflow** su `integrazione-webtorrent` → motivo e
`PUBBLICA`. Dopo i controlli il job «promuovi» aspetta te: **Review deployments** → `produzione` → **Approve**.
Segue la verifica automatica di entrambi i servizi. Solo dopo parte il monitoraggio delle 24 ore.

## Cose che controlli tu nelle 24 ore
Il monitoraggio non ha accesso agli eventi di Render (servirebbe una chiave API, che non vogliamo creare).
Render → flixit-backend → **Events**: cerca «Out of memory», «Instance failed» o riavvii non richiesti, soprattutto
negli orari in cui il monitoraggio segnala un riavvio.
