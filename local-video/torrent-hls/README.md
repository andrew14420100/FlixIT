# Riproduzione HLS da una sorgente registrata

Il servizio avvia un solo torrent alla volta, quando il player richiede la playlist. Installare Node.js, FFmpeg con `libx264` e `zscale`, quindi installare le dipendenze in questa cartella con npm. Se npm richiede l'approvazione dello script di installazione del modulo nativo, consentire solo `node-datachannel` nel progetto.

Impostare `FLIXIT_TORRENT_REGISTRY` al percorso di un file JSON sul server, fuori dal repository. Le chiavi sono gli infohash BitTorrent v1 in esadecimale minuscolo. Ogni voce contiene il `magnet`, il `file` corrispondente al percorso esatto esposto da WebTorrent (`torrent.files[].path`) e `hdr` uguale a `true` per sorgenti HDR PQ. Registrare solo sorgenti di cui si hanno i diritti di distribuzione. Gli utenti del sito non possono registrare nuove sorgenti sul servizio.

Impostare `FLIXIT_PLAYER_ORIGIN` all'origine esatta del frontend e avviare `node server.mjs`. Il servizio ascolta su loopback, porta 8090 (oppure `PORT`). Per una prova locale, impostare `REACT_APP_TORRENT_HLS_ORIGIN=http://127.0.0.1:8090` nella build frontend. Oltre al registro del servizio, il magnet deve essere già associato al titolo nel pannello Studio.

Per una distribuzione remota serve un reverse proxy HTTPS davanti al servizio e l'origine HTTPS corrispondente nella build frontend. Il prototipo usa spazio temporaneo sia per il torrent sia per HLS. Dimensionare lo spazio per il contenuto, non avviare più istanze contro la stessa porta e applicare i limiti di accesso del proprio ambiente prima di esporlo.
