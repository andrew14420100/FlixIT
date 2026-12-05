# Limiti noti e lavoro non completato

Lo stato aggiornato di ogni voce aperta è in [BACKLOG.md](BACKLOG.md).

Elenco onesto di ciò che questo intervento **non** ha fatto o non ha potuto verificare.

## Verifiche non eseguite

| Richiesta | Stato | Motivo |
|---|---|---|
| Osservazione di 24 ore senza crash | **non eseguita** | richiede la versione in produzione: si fa dopo la pubblicazione, con `/api/admin/health/details` e le metriche di Render |
| Test su iPhone, iPad, Android, smart TV reali | **non eseguiti** | nessun dispositivo fisico disponibile; solo emulazione (COMPATIBILITY-REPORT) |
| INP | **non misurato** | è una metrica di campo; Lighthouse in laboratorio dà il TBT, riportato al suo posto |
| Lettura dei log e delle metriche di Render | **non eseguita** | il pannello di Render richiede l'accesso con le tue credenziali; ho usato i dati dell'audit preliminare |
| Indici e query reali su MongoDB Atlas | **non verificati** | nessun accesso ad Atlas; revisione solo sul codice |
| Collaudo manuale di ogni pulsante del pannello e di ogni percorso utente (registrazione, recupero password, pagamenti, eliminazione account…) | **parziale** | coperti dai test esistenti (`test_auth_api`, `test_admin_users_api`, `test_account_erasure`, `test_permissions_api`, `e2e/stack/admin.spec.ts`, `inviti.spec.ts`) e dai nuovi; nessun collaudo manuale in produzione, niente pagamenti reali |
| Prova di saturazione con carico crescente | **non eseguita** | la prova di memoria usa ritmi costanti (fino a ~7 richieste/s); punto di saturazione non determinato |

## Lavoro rimandato di proposito

- **CSS**: 48 fogli attivi, 3.146 `!important`, 53 selettori in 3 o più file (nomi come *Final*, *Exact*,
  *Fixes*, *Overrides*). Consolidarli senza test visivi cambierebbe il design. Piano: test di confronto delle
  schermate (Playwright `toHaveScreenshot`) su home, scheda, player, admin a 4 risoluzioni; poi unire un gruppo di
  fogli alla volta (prima i *mobile-*), ogni passo verificato dalle schermate.
- **`server_core.py`** (4.126 righe): la separazione in moduli è utile ma rischiosa da fare in blocco. Ordine
  consigliato: cache e client TMDB → righe del catalogo → autenticazione admin. Le nuove parti di questo intervento
  sono già in moduli separati (`bounded_cache`, `seo`, `tmdb_proxy`).
- **Errori ignorati**: restano 33 `except …: pass` nel backend (es. `services/ads.py` 6, `torrent_archive.py` 3)
  e 77 `catch {}` vuoti nel frontend, quasi tutti su operazioni facoltative (localStorage, analytics). Sono stati
  corretti quelli nei percorsi toccati (home, sitemap, indice italiano, avvio, catalogo).
- **MongoDB sincrono**: pymongo è sincrono; i percorsi caldi delle righe ora girano in un thread, molti endpoint
  minori no. Il passaggio a un driver asincrono è un lavoro a sé.

## Limiti dell'infrastruttura gratuita

- **Render Free**: 512 MiB, un'istanza, sospensione dopo inattività con riavvio a freddo di oltre un minuto
  (osservato il 5/12: 503 «Application loading» per circa 90 s). Ora il proxy lo trasforma in un 503 JSON e il
  frontend mostra un messaggio temporaneo, ma l'attesa resta.
- **Studio su Render**: il disco del servizio è effimero (si azzera a ogni riavvio o pubblicazione) e non ci sono
  ffmpeg né l'importatore. Lo Studio ora lo dichiara. Per usarlo davvero serve un disco persistente (a pagamento su
  Render) oppure il server video separato già previsto da `local-video/` con `STUDIO_DATA_DIR`. Nessun servizio a
  pagamento è stato attivato.
- **Allegati in GridFS**: occupano il database Atlas (piano gratuito 512 MB). Con immagini da 5 MB al massimo e
  l'uso attuale dei ticket il margine è ampio, ma va tenuto d'occhio.
- **Cloudflare Pages** pubblica indipendentemente da GitHub (vedi DEPLOYMENT-AND-ROLLBACK).

## Effetti collaterali attesi della 2.25.1

- Nei primi minuti dopo un riavvio, una riga può mostrare per qualche secondo meno titoli recenti: quelli non
  ancora verificati come disponibili in Italia restano nascosti finché la verifica in background non finisce
  (stessa regola usata quando TMDB non risponde). Prima la riga stessa attendeva fino a 27 s.
- La cache TMDB tiene meno voci (budget in byte): un po' più di richieste a TMDB per titoli rari.
- CORS ristretto: un'applicazione esterna che chiamasse il backend da un altro dominio con credenziali non
  funzionerebbe più (il sito usa il proxy sullo stesso dominio).
