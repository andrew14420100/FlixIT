# Credenziali di Dove Guardarlo

Nessuna credenziale va scritta nel codice: il repository è pubblico.

| Variabile | Dove | Obbligatoria | Note |
|---|---|---|---|
| `JWT_SECRET` | Render (backend) | Sì: senza, o se è debole, il backend non parte | Almeno 32 caratteri casuali. Cambiarla fa uscire tutti gli utenti. |
| `TMDB_API_KEY` | Render (backend) e GitHub Actions (secret) | Sì per il catalogo | Chiave v3 o token di lettura v4 (`eyJ…`). Il sito la usa solo tramite `/api/tmdb/…`. |
| `MONGO_URL` | Render | Sì | Con la password di Atlas. |
| `STRIPE_SECRET_KEY` | Render | Solo per i pagamenti | |

Su Cloudflare Pages non serve nessuna chiave: `REACT_APP_TMDB_V3_API_KEY` e `REACT_APP_API_ENDPOINT_URL` non sono più usate.

Controlli automatici:
- `scripts/secret_scan.py` gira su ogni push e pull request (workflow «Controllo credenziali») e sulla build del sito (Quality Gate). Stampa solo file, riga, tipo e impronta, mai il valore.
- In locale: `git config core.hooksPath scripts/hooks` attiva lo stesso controllo prima di ogni commit.
- Falsi positivi verificati: impronta in `.secret-scan-allow`, con il motivo.
