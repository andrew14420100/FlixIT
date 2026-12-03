# Dove Guardarlo

Catalogo italiano di film e serie TV: per ogni titolo mostra su quali piattaforme ufficiali è disponibile, con prezzi, qualità (4K/HD), uscite in arrivo e Top 10 aggiornata ogni giorno.

Sito: https://doveguardarlo.eu

## Struttura

- `frontend/` — React (CRA + craco, MUI). Pubblicato su Cloudflare Pages; le Pages Functions in `frontend/functions/` fanno da proxy verso il backend e generano meta tag, anteprime social e `sitemap.xml` per ogni pagina.
- `backend/` — FastAPI su Render, dati su MongoDB. Fonti: TMDB e JustWatch per disponibilità, prezzi, uscite e classifiche; bot Telegram per canale e avvisi.

## Sviluppo locale

```bash
# backend
cd backend && pip install -r requirements.txt && uvicorn server:app --reload

# frontend
cd frontend && yarn install && yarn start
```

Le variabili d'ambiente (chiavi TMDB, MongoDB, token Telegram) stanno nei pannelli di Render e Cloudflare, non nel repository.

## Versioni

Ogni modifica al sito aumenta la versione e aggiunge una voce in `frontend/src/config/release.ts`, mostrata agli utenti nel popup delle novità.
