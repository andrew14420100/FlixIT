# Prestazioni — prima e dopo

Tutti i valori sono misurati in GitHub Actions; i dati grezzi sono sul ramo `dati-stabilita`.
«Prima» = codice in produzione `9e05de5`, «dopo» = ramo `stability-experience-update`.

## Condizioni

| | Backend (prova di memoria) | Frontend (Lighthouse) |
|---|---|---|
| Macchina | runner GitHub `ubuntu-24.04` (4 vCPU, 16 GB) | runner GitHub, `benchmarkIndex` 3393–3558 |
| Software | Python 3.11.9, uvicorn 1 worker, MongoDB 7 locale, TMDB finto (ritardo 40 ms) | Lighthouse 12.2.1, Chrome headless |
| Rete | locale | mobile: Moto G Power simulato, 4G lenta, CPU ×4; desktop: preset desktop |
| Cache | avvio a freddo, cache vuote | prima visita (cache del browser vuota) |
| Codice | `9e05de5` contro il ramo: `d3e23450` (versione definitiva: durata, carico e confronto), `4637d0b2` (carico) | `https://doveguardarlo.eu` contro l'anteprima del ramo, **stesso backend di produzione** |

**Attenzione.** Il runner ha molta più CPU di Render Free (0,1 CPU condivisa): le latenze assolute e la capacità
non valgono per Render. Valgono i confronti nelle stesse condizioni e l'andamento della memoria, che non dipende
dalla CPU. I dati di Render (metriche e log) non erano accessibili da qui.

## Backend: memoria (stesso traffico, 10 minuti, 4 SEO/s + 3 richieste/s)

| | Prima | Dopo |
|---|---|---|
| RSS dopo l'avvio | 243–285 MiB (6 corse) | 131–166 MiB (6 corse) |
| RSS massimo | **874–878 MiB** | **208–226 MiB** |
| Errori (timeout 30 s), ultime due corse | 16 e 2 | **0 e 0** |
| Supera 512 MiB (limite Render) | dopo 15 s | mai |
| Processo vivo alla fine | sì (in CI non c'è il limite) | sì |

## Backend: prova di durata (60 minuti, 0,5 SEO/s + 2 richieste/s)

Versione definitiva `d3e23450` (run 47556772540, 5/12 sera):

| Minuto | 0 | 5 | 10 | 20 | 30 | 40 | 50 | 58 |
|---|---|---|---|---|---|---|---|---|
| RSS (MiB) | 136 | 181 | 198 | 211 | 218 | 224 | 226 | 228 |

8.968 richieste, **0 errori**, nessun riavvio. p95 a regime: righe 0,25 s, ricerca 0,29 s, archivio 0,04 s.
La crescita rallenta (+6, +2,4, +1,7 MiB negli ultimi tre intervalli di 10 minuti; ~18 MiB/h sull'ultima mezz'ora,
in calo): le cache si riempiono verso il loro budget. Massimo 228 MiB, sotto l'obiettivo di 350 MiB.
**Una prova di 60 minuti non dimostra le 24 ore**: va osservata la produzione (BACKLOG D-1).

La prova precedente (`ef26da28`) aveva 8 timeout su `/api/public/sections/data` nei primi 3 minuti; la correzione
successiva li ha eliminati, come conferma questa ripetizione.

## Backend: latenze dopo un avvio (stesso traffico, p95)

| Richiesta | Prima | Dopo |
|---|---|---|
| righe del catalogo | 22,8–30,0 s | **2,08 s** |
| ricerca | 22,6–30,0 s | **2,07 s** |
| archivio | 21,9–29,5 s | **2,08 s** |
| SEO (crawler) | 90–132 ms | 83 ms |
| scheda (proxy TMDB) | 80–117 ms | 81 ms |

Nel job `memoria-backend` del Quality Gate (4 minuti) i timeout a 30 s sono passati da 13 a **0** con la correzione
di `/api/public/sections/data`.

Il p95 di ~2 s è il tetto voluto dell'attesa di verifica (F-02) e riguarda solo i primi minuti dopo un avvio;
a regime (prova di durata) righe 0,30 s, ricerca 0,37 s, archivio 0,52 s al p95.

## Backend: carico crescente (navigazione 2 → 35 richieste/s, crawler 0,5/s, versione finale)

| Gradino | Richieste | Errori | p50 | p95 | p99 |
|---|---|---|---|---|---|
| 2/s (subito dopo l'avvio) | 221 | 0 | 56 ms | 2,09 s | 2,13 s |
| 5/s | 493 | 0 | 52 ms | 2,06 s | 2,12 s |
| 10/s | 937 | 0 | 50 ms | 0,25 s | 0,30 s |
| 20/s | 1.832 | 0 | 21 ms | 0,29 s | 0,42 s |
| 35/s | 3.169 | 0 | 12 ms | 0,35 s | 0,65 s |
| ritorno a 2/s | 301 | 0 | 51 ms | 0,24 s | 0,28 s |

Versione definitiva: RSS massimo 236 MiB, nessun errore (corsa precedente 228 MiB). Il p95 di ~2 s nei primi gradini è l'attesa limitata dopo l'avvio.
Le 624 risposte 429 vengono dal limite per IP del proxy TMDB (240 al minuto): tutto il carico arriva da un solo IP,
in produzione è distribuito. **Saturazione non raggiunta a 35 richieste/s su questa macchina**; su Render Free la
capacità è molto più bassa e non è stata misurata. Recupero dopo il picco: immediato.

## Frontend: Lighthouse (mediana di 3 corse, produzione → ramo)

| Pagina | Dispositivo | Performance | LCP | TBT | CLS | KB | Richieste |
|---|---|---|---|---|---|---|---|
| home | mobile | 65 → 66 | 6,6 → 6,4 s | 318 → 320 ms | 0,005 | 1.222 → 1.213 | 62 → 57 |
| home | desktop | 89 → 92 | 1,4 → 1,4 s | 141 → 110 ms | 0,065 | 12.103 → 12.000 | 128 → 122 |
| scheda | mobile | 65 → 75 | 10,1 → 4,5 s | 246 → 255 ms | 0 | 8.186 → 8.178 | 72 → 70 |
| scheda | desktop | 87 → 89 | 2,3 → 2,1 s | 0 → 0 ms | 0 | 1.617 → 1.608 | 59 → 57 |
| archivio | mobile | 64 → 68 | 5,6 → 5,3 s | 455 → 407 ms | 0,001 | 1.014 → 1.005 | 56 → 54 |
| archivio | desktop | 89 → 91 | 1,9 → 1,7 s | 30 → 24 ms | 0,088 | 1.533 → 1.524 | 102 → 100 |
| privacy | mobile | 84 → 87 | 3,8 → 3,6 s | 114 → 117 ms | 0 | 685 → 678 | 32 → 30 |
| privacy | desktop | 99 → 99 | 0,9 → 0,8 s | 0 → 0 ms | 0 | 392 → 382 | 17 → 15 |

Lettura onesta: le differenze sono piccole e in parte rumore. La scheda su mobile ha corse molto variabili in
entrambi i casi (produzione 64–77, ramo 66–77; LCP 4,1–11,3 s contro 4,3–9,8 s): il «65 → 75» **non** è un
miglioramento dimostrato. Il ramo fa 2–6 richieste in meno per pagina (niente risposte duplicate del catalogo).

Bundle: JS iniziale 768 → 770 KB (242 KB gzip invariati), CSS iniziale 285 KB invariato, JS totale 2.502 → 2.510 KB.

## Obiettivi non raggiunti

| Obiettivo | Risultato | Perché | Proposta |
|---|---|---|---|
| Lighthouse ≥ 90 | desktop 89–99 sì (archivio 91, scheda 89); **mobile 66–87 no** | su mobile lento l'LCP dipende dall'immagine grande della home e della scheda e da 770 KB di JS iniziale (hls.js 581 KB è già separato) | immagini del riquadro principale con `srcset` per mobile (Lighthouse stima 146 KB e 450 ms), JS non usato all'avvio (88–194 KB), CSS non usato (44 KB) |
| LCP ≤ 2,5 s | desktop sì (0,8–2,1 s), **mobile no** (3,6–6,4 s) | come sopra | come sopra |
| INP ≤ 200 ms | **non misurato** | serve un dato di campo; il TBT in laboratorio è 0–407 ms | misurare con `web-vitals` sugli utenti reali |
| CLS ≤ 0,1 | sì (0–0,089) | | |
| RAM backend < 350 MiB | sì (max 228 MiB in CI, anche in 60 minuti) | | conferma su Render in 24 ore |

Non ho degradato immagini o rinviato funzioni per alzare il punteggio.
