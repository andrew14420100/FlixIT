# Lavoro aperto dopo la 2.25.1

Questo elenco esiste perché nulla venga considerato risolto solo perché il Quality Gate è verde.
Ogni voce resta aperta finché non c'è una prova (misura, test o verifica su dispositivo) scritta qui accanto.

Stato: **aperto** · **in corso** · **fatto (prova: …)**

## Prima della pubblicazione

| ID | Voce | Stato |
|---|---|---|
| P-1 | Progetto Cloudflare Workers `flixit` | verificato inutilizzato (0 invocazioni in 7 giorni, 0 domini e route, workers.dev disattivato, build tutte fallite); scollegamento Git **approvato** (non eliminazione), da fare dopo la messa in sicurezza (procedura F4); aperto finché il controllo non sparisce dalle PR |
| P-2 | Pubblicazione controllata per Pages e Render (ramo `produzione`) | preparato — da attivare nell'ordine di DEPLOYMENT-AND-ROLLBACK con la tua conferma |
| P-3 | Compatibilità frontend/backend durante la distribuzione | **aperto**: l'esito del 5/12 non vale, i 5xx su `/api/tmdb/configuration` erano dovuti alla chiave TMDB mancante. Il workflow ora fallisce con qualunque 5xx e con test saltati; da ripetere dopo l'inserimento di `TMDB_API_KEY` |
| P-4 | Prova di durata di 60 minuti sulla versione definitiva | fatto (prova: run 47556772540 su `d3e23450`, 8.968 richieste, 0 errori, RSS max 228 MiB); va ripetuta se il codice del backend cambia ancora prima della pubblicazione |
| P-5 | Studio: nessun video perso su spazio effimero | fatto nel codice (caricamenti rifiutati, test); 0 lavori in produzione il 5/12 ~20:15 UTC; **da ricontrollare subito prima di cambiare ramo** |
| P-6 | Ritorno sicuro a una versione precedente | in corso: script provati in locale; «Collaudo della pubblicazione» riuscito sul ramo di prova (run 47565579373: ritorno a 9e05de5 riconosciuto per file, verifica negativa su f89c50a); manca la «solo prova» su `produzione`, possibile solo dopo l'unione |
| P-7 | Protezione reale di `produzione`: due rulesets, una sola chiave, ambiente con approvazione e senza bypass degli amministratori | preparato e controllato in locale (18 casi simulati per `controlla_protezioni.py`); **da creare da te** (PROCEDURA-GUIDATA, fasi B-D), poi collaudo della chiave dal PC e «Collaudo delle protezioni» |
| P-10 | Pausa vera durante la migrazione (Render Auto-Deploy Off, Pages senza pubblicazioni automatiche di produzione) | da fare (procedura, fase A) |
| P-11 | Separazione dei privilegi: nessuna chiave o ambiente di collaudo (l'eccezione «Deploy keys» vale per tutte le chiavi) | fatto nel codice; da verificare nel pannello: una sola chiave con scrittura (D2) |
| P-8 | Il push del workflow avvia Pages e Render | Pages: da «Collaudo della pubblicazione»; Render: si prova solo alla prima pubblicazione reale (verifica automatica, fallisce se Render non pubblica) |
| P-9 | Monitoraggio 24 ore pronto prima della pubblicazione | preparato: parte solo dopo la verifica di entrambi i servizi; classifica i riavvii (avvio a freddo, crash per memoria, non spiegato, nuova distribuzione) e le indisponibilità. Provato in locale con un servizio finto (11 casi); funziona solo da `main`; gli eventi di Render restano da guardare a mano |

## Dopo la pubblicazione

| ID | Voce | Come si verifica | Stato |
|---|---|---|---|
| D-1 | **24 ore di stabilità in produzione** | «Monitoraggio delle prime 24 ore»: ogni 30 minuti RSS, riavvii (campo `avviato`), stato e tempi di `/api/health` e `/ready`, sito, 4 controlli di fumo, 5xx; campioni su `dati-stabilita`. In più, a mano: `/api/admin/health/details` (richieste lente, errori del browser) ed eventi di Render («Out of Memory») | aperto |
| D-2 | Smoke test dopo la pubblicazione | automatico nel workflow; esito da riportare qui | aperto |
| D-3 | Prova che Render pubblica il commit spinto dal workflow | prima pubblicazione: passo Render di «Verifica della pubblicazione» | aperto |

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
