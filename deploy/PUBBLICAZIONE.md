# Pubblicare FlixIT gratis (Cloudflare Pages + Render + MongoDB Atlas) su doveguardarlo.eu

| Parte | Servizio gratuito | Indirizzo |
|---|---|---|
| Sito (React) | Cloudflare Pages | doveguardarlo.pages.dev → doveguardarlo.eu |
| Backend (FastAPI) | Render, piano Free | flixit-backend.onrender.com (si raggiunge da /api sul sito) |
| Database | MongoDB Atlas, cluster M0 | — |

## 1. Database (MongoDB Atlas)
1. Crea un cluster **M0 (Free)**, regione Europa.
2. Database Access: crea un utente con password. Network Access: aggiungi `0.0.0.0/0` (Render non ha IP fissi).
3. Copia la stringa di connessione `mongodb+srv://...`.
4. Copia i dati dal backup di Emergent:
   `mongorestore --uri "<stringa Atlas>" --gzip --archive=/app/.backups/pre-webtorrent-*/mongo-local.archive.gz --nsInclude 'FlixIt.*'`

## 2. Backend (Render)
1. New → Blueprint → repository `andrew14420100/FlixIT`, branch `integrazione-webtorrent` (usa `render.yaml`).
2. Variabili: `MONGO_URL` = stringa Atlas; le altre (JWT_SECRET, TMDB_API_KEY, PayPal/Stripe se usati...) copiale da `backend/.env` su Emergent.
3. Controllo: `https://flixit-backend.onrender.com/api/public/torrent/status` risponde `{"enabled":true}`.

## 3. Sito (Cloudflare Pages)
1. Workers & Pages → Create → Pages → collega GitHub → `FlixIT`, branch `integrazione-webtorrent`.
2. Root directory `frontend`, build command `CI=false yarn build` (con CI=true gli avvisi di ESLint bloccherebbero la build), output `build`.
3. Variabili: `NODE_VERSION=20`, `REACT_APP_BACKEND_URL=` (vuota: le API passano da /api), `BACKEND_ORIGIN=https://flixit-backend.onrender.com`.
4. La funzione `frontend/functions/api/[[path]].js` inoltra `/api/*` al backend; `public/_headers` dà al service worker di WebTorrent i permessi giusti.

## 4. Dominio doveguardarlo.eu (Register.it)
1. In Cloudflare: Add a site → `doveguardarlo.eu` (piano Free). Cloudflare indica due nameserver.
2. In Register.it, sul dominio: cambia i DNS/nameserver con quelli di Cloudflare.
3. In Cloudflare Pages → Custom domains → aggiungi `doveguardarlo.eu` e `www.doveguardarlo.eu`.

## Limiti del piano gratuito
- Render Free si mette in pausa dopo 15 minuti senza visite: la prima apertura successiva richiede circa 30-60 secondi.
- Render Free ha un disco temporaneo: i video caricati in FlixIT Studio non restano dopo un riavvio.
- Il servizio locale dei trailer (`trailers-api`) non viene pubblicato: si usano i trailer di TMDB.
- Gli allegati dei ticket usano lo storage di Emergent (EMERGENT_LLM_KEY): fuori da Emergent potrebbero non funzionare.
- Il ponte video di WebTorrent passa dal backend: consuma banda del piano gratuito di Render.
