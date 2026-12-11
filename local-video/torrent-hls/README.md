# Riproduzione HLS da una sorgente registrata

Il servizio avvia un solo torrent alla volta, quando il player richiede la playlist. Installare Node.js, FFmpeg con `libx264` e `zscale`, quindi installare le dipendenze in questa cartella con npm. Se npm richiede l'approvazione dello script di installazione del modulo nativo, consentire solo `node-datachannel` nel progetto.

Impostare `FLIXIT_TORRENT_REGISTRY` al percorso di un file JSON sul server, fuori dal repository. Le chiavi sono gli infohash BitTorrent v1 in esadecimale minuscolo. Ogni voce contiene il `magnet`, il `file` corrispondente al percorso esatto esposto da WebTorrent (`torrent.files[].path`) e `hdr` uguale a `true` per sorgenti HDR PQ. Registrare solo sorgenti di cui si hanno i diritti di distribuzione. Gli utenti del sito non possono registrare nuove sorgenti sul servizio.

Impostare `FLIXIT_PLAYER_ORIGIN` all'origine esatta del frontend e avviare `node server.mjs`. Il servizio ascolta su loopback, porta 8090 (oppure `PORT`). Per una prova locale, impostare `REACT_APP_TORRENT_HLS_ORIGIN=http://127.0.0.1:8090` nella build frontend. Oltre al registro del servizio, il magnet deve essere già associato al titolo nel pannello Studio.

Per una distribuzione remota serve un reverse proxy HTTPS davanti al servizio e l'origine HTTPS corrispondente nella build frontend. Il prototipo usa spazio temporaneo sia per il torrent sia per HLS. Dimensionare lo spazio per il contenuto, non avviare più istanze contro la stessa porta e applicare i limiti di accesso del proprio ambiente prima di esporlo.

## Uso dei magnet salvati in Admin

Per usare il catalogo già esistente, impostare `FLIXIT_TORRENT_HLS_TOKEN` con lo stesso segreto sul backend e sul servizio HLS. Sul servizio impostare `FLIXIT_TORRENT_API_ORIGIN` all'origine HTTPS del backend. In questa modalità `FLIXIT_TORRENT_REGISTRY` è facoltativo. Il servizio seleziona il video più grande oppure quello che corrisponde al nome file indicato in Admin. Un magnet senza peer raggiungibili può restare indisponibile.

`FLIXIT_HLS_MAX_HEIGHT` può valere 720 (predefinito), 1080 o 2160. La codifica conserva la frequenza dei fotogrammi e non aumenta la risoluzione di partenza. La conversione 4K in tempo reale richiede una macchina che sostenga il carico della sorgente, inclusi decodifica e tone mapping quando necessari. Limitare l'accesso al servizio, lo spazio temporaneo e il traffico in uscita secondo l'ambiente di distribuzione.

## Preparazione anticipata e durata completa

Impostare `FLIXIT_HLS_VOD_DIR` sul servizio HLS a una directory persistente scrivibile. Con systemd e `DynamicUser=yes` usare `StateDirectory=flixit-torrent-hls` e `FLIXIT_HLS_VOD_DIR=/var/lib/flixit-torrent-hls`. Sul backend configurare `FLIXIT_TORRENT_HLS_ORIGIN` con l’origine HTTPS del servizio. Il backend richiede la preparazione quando salva o abilita un magnet; per una sorgente già salvata si può abilitarla di nuovo da Admin. Il servizio accetta una sola conversione simultanea e fino a otto richieste in attesa. Le richieste ancora in coda vanno reinviate se il processo viene riavviato.

Il worker pubblica la playlist soltanto dopo aver completato il video. Le playlist concluse restano disponibili sul disco dopo la visione e i riavvii. Il player mostra così la durata intera e carica i segmenti necessari alla riproduzione, senza scaricarli tutti prima di partire. Monitorare lo spazio del volume e rimuovere i file che non sono più necessari.
