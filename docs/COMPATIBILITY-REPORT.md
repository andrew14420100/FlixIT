# Compatibilità

**Nessuna verifica su dispositivi fisici è stata eseguita in questo intervento.** Tutto ciò che segue viene da
emulazioni Playwright in GitHub Actions e non dimostra il comportamento dell'hardware reale.

## Emulazioni eseguite

| Ambiente | Motore | Dove | Esito |
|---|---|---|---|
| Desktop Chrome 1440×900 | Chromium 131 | `e2e-stack` (Quality Gate) | vedi QA-REPORT |
| Pixel 7 | Chromium 131 | `e2e-stack` (inviti) | vedi QA-REPORT |
| Lighthouse mobile (Moto G Power simulato, 4G lenta, CPU ×4) e desktop | Chromium | `stabilita-prestazioni.yml` | PERFORMANCE-REPORT |
| iPhone, iPad, tablet Android, Safari desktop | WebKit / Chromium emulati | PR #62, run 47474761351 (4/12) | sotto |

### Risultati della PR #62 (verifica residui, emulazione)

- **Trailer automatici su smartphone**: nella home su telefono il riquadro principale mostra solo la locandina
  per scelta (dalla 2.11.0); nella scheda del titolo il trailer parte (iPhone emulato, WebKit).
- **Tablet**: i timeout dei clic erano causati dalla finestra delle novità aperta sopra la pagina (artefatto del test,
  non un difetto del sito).
- **Safari (WebKit)**: Dune e Interstellar si riproducono. Gli errori al passaggio a 1080p sono un limite noto di
  Playwright WebKit (niente HLS nativo, varianti ac-3/ec-3), non di Safari.
- **Android**: risultato non valido, il Chromium di Playwright non ha i codec H.264/AAC.

## Cosa cambia per i browser con la 2.25.1

- Il player distingue «formato non supportato da questo browser» (MediaError 4) da un errore di rete.
- Nessuna API nuova lato browser: `AbortController`, `Map`, `performance.now` erano già usati.
- La cache delle richieste legge i corpi con `arrayBuffer()` (Safari 10.1+, tutti i browser moderni).

## Da verificare su dispositivi reali

Prima della pubblicazione o subito dopo: iPhone (Safari) e Android (Chrome) per home, scheda, trailer, «Guarda»
e messaggi di errore; iPad in orizzontale e verticale; una smart TV con telecomando (navigazione a frecce già
presente in `tvNavigation`). Questi controlli non si possono sostituire con l'emulazione.
