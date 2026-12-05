# Lavoro aperto dopo la 2.25.1

Questo elenco esiste perché nulla venga considerato risolto solo perché il Quality Gate è verde.
Ogni voce resta aperta finché non c'è una prova (misura, test o verifica su dispositivo) scritta qui accanto.

Stato: **aperto** · **in corso** · **fatto (prova: …)**

## Prima della pubblicazione

| ID | Voce | Stato |
|---|---|---|
| P-1 | Progetto Cloudflare Workers `flixit`: confermare dal pannello che non ha deployment né domini, poi scollegarlo (DEPLOYMENT-AND-ROLLBACK) | aperto — prova raccolta: 200 build su 200 fallite dal 2/12; manca la verifica nel pannello |
| P-2 | Pubblicazione controllata per Pages e Render (ramo `produzione`) | preparato — da attivare con la tua conferma |
| P-3 | Compatibilità frontend/backend durante la distribuzione | fatto (prova: run «Compatibilità frontend/backend» del 5/12, 8/8 e 5/5 test superati nelle due combinazioni miste, nessun errore dovuto al miscuglio; QA-REPORT) |
| P-4 | Prova di durata di 60 minuti sulla versione definitiva | fatto (prova: run 47556772540 su `d3e23450`, 8.968 richieste, 0 errori, RSS max 228 MiB) |
| P-5 | Studio: nessun video perso su spazio effimero | fatto nel codice (caricamenti rifiutati, test); da controllare prima di pubblicare che non ci siano caricamenti in corso |
| P-6 | Ritorno sicuro a una versione precedente | preparato (workflow + script provati in locale); da provare in modalità «solo prova» dopo l'unione |

## Dopo la pubblicazione

| ID | Voce | Come si verifica | Stato |
|---|---|---|---|
| D-1 | **24 ore di stabilità in produzione** | `/api/admin/health/details` ogni poche ore (RSS, richieste lente, 5xx, errori del browser), metriche e eventi di Render (nessun «Out of Memory», nessun riavvio non voluto), `/api/health/ready` | aperto |
| D-2 | Smoke test dopo la pubblicazione | automatico nel workflow; esito da riportare qui | aperto |

## Prestazioni

| ID | Voce | Dato di partenza | Stato |
|---|---|---|---|
| M-1 | Lighthouse mobile ≥ 90 su home, scheda, archivio | 66–87 (PERFORMANCE-REPORT) | aperto |
| M-2 | LCP mobile ≤ 2,5 s | 3,6–6,4 s | aperto |
| M-3 | Immagini del riquadro principale con `srcset` per mobile | Lighthouse stima 146 KB e 450 ms | aperto |
| M-4 | JS non usato all'avvio (88–194 KB) e CSS non usato (44 KB) | | aperto |
| M-5 | INP misurato sugli utenti reali (`web-vitals`, inviato come gli errori del browser) | non misurato | aperto |

## Codice e interfaccia

| ID | Voce | Dato di partenza | Stato |
|---|---|---|---|
| C-1 | Consolidamento CSS con test di confronto delle schermate (prima i fogli *mobile-*) | 48 fogli, 3.146 `!important`, 53 selettori in 3+ file | aperto |
| C-2 | Separare `server_core.py` per responsabilità (cache/TMDB → righe → admin) | 4.126 righe | aperto |
| C-3 | Errori ignorati residui | 33 `except: pass` backend, 77 `catch {}` frontend | aperto |
| C-4 | MongoDB sincrono negli endpoint minori | | aperto |

## Compatibilità e collaudo

| ID | Voce | Stato |
|---|---|---|
| K-1 | iPhone (Safari) reale: home, scheda, trailer, «Guarda», messaggi di errore, schermo intero | aperto |
| K-2 | Android (Chrome) reale | aperto |
| K-3 | iPad e tablet Android, verticale e orizzontale | aperto |
| K-4 | Smart TV con telecomando | aperto |
| K-5 | Collaudo funzionale manuale in produzione: registrazione, accesso, recupero e modifica password, sessioni, preferiti, «La mia lista», «Continua a guardare», notifiche, ticket con allegato, eliminazione account (account di prova) | aperto |
| K-6 | Pannello admin, ogni sezione e ogni azione (utenti, ruoli, permessi, inviti, contenuti, hero, menu, sezioni, Top 10, trailer, artwork, in arrivo, Studio, notifiche, ticket, sicurezza, log, abbonamenti, pagamenti in modalità test, configurazioni) | aperto |
| K-7 | Prova di saturazione realistica (la CI ha 4 vCPU, Render Free 0,1): capacità su un ambiente con risorse simili | aperto |

## Studio

| ID | Voce | Stato |
|---|---|---|
| S-1 | Spazio persistente senza costi per lo Studio. Opzioni: server video separato già previsto da `local-video/` (un PC o un mini server tuo, `STUDIO_DATA_DIR`), oppure il piano gratuito di Cloudflare R2 (10 GB) **se** l'attivazione non richiede un pagamento: da verificare prima, nessuna attivazione senza il tuo consenso | aperto |
| S-2 | Importatore (ffmpeg) attivo dove c'è lo spazio persistente | aperto |
