# WebTorrent per FlixIT

Libreria ufficiale `webtorrent` (MIT, https://github.com/webtorrent/webtorrent), **non modificata**,
compilata in un solo file per il browser. È separata dalle dipendenze del sito: non entra nel
bundle principale e viene caricata solo quando il player avvia una sorgente torrent.

Aggiornare / ricompilare (serve Node 22+):

    cd frontend/webtorrent-bundle
    npm install
    npm run build

Il risultato va in `frontend/public/webtorrent-lib/`:
- `webtorrent.bundle.js` - la libreria
- `sw.min.js` - il service worker ufficiale che serve i video al tag <video> (streaming con seek)
- `LICENSE`, `VERSION`

La cartella si chiama `webtorrent-lib` e non `webtorrent` perché il service worker ufficiale
intercetta tutti gli indirizzi `/webtorrent/...` (sono gli stream dei video).
