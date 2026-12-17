# Crypto Phantom / Solana Pay + Unlimited Cinema — deploy e rollback

## Stato sicurezza
- Incassi reali Solana **mainnet disabilitati di default**: `FLIXIT_CRYPTO_MAINNET_ENABLED=false` (o assente).
- Non attivare mainnet finché requisiti fiscali, compatibilità professionale e diritti sui contenuti non sono verificati.
- Devnet è collaudo senza denaro reale: una verifica Devnet produce `paid_test` e **non** attiva Premium/Unlimited Cinema.
- Nessuna chiave privata o seed viene richiesta o salvata. Solo indirizzo pubblico wallet.

## Configurazione Andrea
1. Admin → Criptovalute.
2. Rete `Solana`, valuta `USDC`, ambiente `Devnet` per collaudo.
3. Incolla solo l'indirizzo pubblico Phantom. Link HTTPS facoltativo.
4. Attiva lo switch e salva.
5. In Premium genera QR: importo USDC da cambio ECB EUR/USD + spot Coinbase USDC/USD, scadenza 15 minuti, reference univoco.
6. Dopo pagamento Devnet premi “Ho pagato: verifica ora” (polling ogni 15s mentre pending).

Mint USDC ufficiali Circle: mainnet `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, devnet `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 decimali).

## Variabili server
- `FLIXIT_CRYPTO_MAINNET_ENABLED=false` — blocco incassi reali.
- `FLIXIT_CRYPTO_DEVNET_GRANTS_PREMIUM=false` — solo ambienti collaudo dedicati; mai produzione.
- `FLIXIT_SOLANA_MAINNET_RPC_URL` / `FLIXIT_SOLANA_DEVNET_RPC_URL` — opzionali. Default RPC pubblici Solana gratuiti con rate limit; per volumi reali usare RPC dedicato lato server.
- Commissioni di rete Solana pagate dal wallet che invia, non dal sito.

## Verifica
Server-side via RPC `getSignaturesForAddress(reference, finalized)` + `getTransaction(finalized, jsonParsed)`: controlla errore tx, reference, mint ufficiale, owner destinatario, delta token ricevuto, importo e scadenza. Signature/reference unici in DB; stati `pending/paid/paid_test/underpaid/expired/invalid/duplicate/blocked_mainnet`. Screenshot non sono prove. Verifica manuale admin resta disponibile e registra nota/signature.

## Unlimited Cinema
Add-on separato, solo con Unlimited attivo: 59,99 € in una sola rata annuale. Rinnovo manuale, notifiche 7/3/1 giorni, nessun addebito automatico. Unlimited scarica 720p/1080p/2K MP4; 4K UHD MKV solo Unlimited+Unlimited Cinema o admin. Il 4K richiede file originale MKV vero (magic EBML verificato): mai MP4 rinominato. Su Bunny servono Keep Original Files e, per vecchi video, re-encode/ricarica con originale MKV; MP4 Fallback resta per 720p/1080p; il 2K viene remuxato lato server dalla rendition HLS 1440p con FFmpeg `-c copy` in MP4 frammentato, solo Unlimited/admin, con concorrenza e timeout limitati e senza Range simulato. Servono anche Keep Original Files e Serve original files per il MKV.

## Deploy
1. Pubblicare backend+frontend insieme (nuovi campi piano `kind`, add-on seed idempotente, indici crypto idempotenti).
2. Lasciare flag mainnet OFF.
3. Configurare Devnet e fare collaudo senza denaro reale.
4. Verificare carta/PayPal esistenti e download 720/1080/2K/MKV.

## Rollback
1. Admin → Criptovalute: spegni switch (oppure torna a legacy HTTPS).
2. `FLIXIT_CRYPTO_MAINNET_ENABLED=false` e riavvia backend se era stato acceso.
3. Le richieste pending scadono; nessuna chiave da revocare.
4. Per rollback codice tornare alla release precedente: piani add-on già seedati restano inerti se il vecchio codice non li mostra; non cancellare transazioni/utenti.
