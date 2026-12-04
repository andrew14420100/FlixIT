# Rollback della 2.24.0

Procedura per tornare alla 2.23.5 se la pubblicazione della 2.24.0 crea problemi. Si sceglie la via più
rapida che basta; il ritorno «in git» (C) serve comunque per rendere il ritorno stabile.

## Stato di partenza (da registrare prima della pubblicazione)

| Cosa | Valore |
| --- | --- |
| Commit in produzione (frontend `integrazione-webtorrent` e backend `main`) | `d85bbbb66d1c86175a9b4dc5bfaa28805ce4e09f` (2.23.5) |
| Etichetta da creare al momento della pubblicazione | `pre-2.24.0` su quel commit |
| Commit di unione della 2.24.0 | annotare dopo il merge (`git log -1 --format=%H`) |

## Compatibilità tra le due metà

Frontend e backend si possono riportare indietro separatamente:

- **Frontend 2.24.0 + backend 2.23.5**: è la combinazione dell'anteprima, provata (la playlist ripiega sui
  dati di prima; in console un 404 atteso su `/api/public/videos`).
- **Frontend 2.23.5 + backend 2.24.0**: il backend aggiunge solo un endpoint e una collezione; provata nel
  workflow «Verifica finale» (job di compatibilità con il frontend di `main`).

## A. Frontend (Cloudflare Pages), circa 1 minuto

1. Cloudflare → Workers e Pages → progetto `flixit` → Deployments.
2. Deployment di produzione del commit `d85bbbb` → menu «⋯» → **Rollback to this deployment**.
3. Effetto immediato, senza build. Attenzione: il push successivo su `integrazione-webtorrent` ripubblica
   quel ramo, quindi segue la via C.

## B. Backend (Render), circa 2 minuti

1. Render → servizio del backend → Events/Deploys.
2. Deploy del commit `d85bbbb` → **Rollback**.
3. Se l'auto-deploy resta attivo, il push successivo su `main` ripubblica: anche qui segue la via C.

## C. Ritorno in git (stabile)

```
scripts/rollback-2.24.0.sh <commit di unione>        # prepara i revert su due rami locali, non pubblica
scripts/rollback-2.24.0.sh <commit di unione> --push # li pubblica (richiede approvazione)
```

Lo script crea `git revert -m 1 <commit di unione>` su `integrazione-webtorrent` e su `main`. Cloudflare e
Render ripubblicano da soli la 2.23.5.

## Dati e cache

- **MongoDB**: nessuna migrazione delle collezioni esistenti. La 2.24.0 aggiunge solo `video_playlists`
  (cache della playlist, ricalcolabile). Si può lasciare o eliminare.
- **Cache di Cloudflare**: il proxy della 2.23.5 non legge la Cache API, quindi le copie salvate dalla
  2.24.0 vengono ignorate e scadono entro un'ora.
- **Browser dei visitatori**: niente service worker. La chiave della home in localStorage non cambia. Chi ha
  già visto le note della 2.24.0 rivede una volta quelle della 2.23.5 (innocuo).

## Verifica dopo il rollback

1. `curl -s https://doveguardarlo.eu/ | grep dg-rev`: non deve trovare nulla (la meta esiste solo dalla 2.24.0).
2. `curl -sI https://doveguardarlo.eu/api/public/platforms/pages | grep -i x-dg-edge`: nessuna intestazione.
3. `https://doveguardarlo.eu/api/health`: risposta 200.
4. Home, una scheda e la ricerca da desktop e da telefono; il trailer della copertina parte.

## Quando tornare indietro

- Errori JavaScript nuovi in console sulle pagine principali, o pagine bianche.
- Trailer che non partono su iPhone o Safari (la parte non verificata in CI).
- Risposte 5xx dalle API, o dati vecchi che restano oltre 2 minuti dopo una modifica in Admin.
