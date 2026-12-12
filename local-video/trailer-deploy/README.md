# Generazione dei trailer da Bunny Stream

Lo Studio associa la playlist principale Bunny al contenuto e salva il lavoro in MongoDB.
Il servizio Azure prende un lavoro per volta e produce un MP4. Il player della scheda
usa l'MP4 pronto come trailer principale. L'opzione iniziale è 90 secondi. Lo Studio
offre anche 60 e 120 secondi e può accodare le sorgenti già presenti.

## Configurazione

Su Render imposta le seguenti variabili.

| Variabile | Valore |
|---|---|
| `FLIXIT_TRAILER_BUNNY_HOST` | Host CDN della libreria Bunny, per esempio `vz-4dc8b930-fdd.b-cdn.net` |
| `FLIXIT_TRAILER_PUBLIC_ORIGIN` | `https://video.doveguardarlo.eu/trailer-generati` |
| `FLIXIT_TRAILER_WORKER_TOKEN` | Un nuovo segreto casuale, condiviso con il servizio Azure |

Sulla VM con Python 3 e FFmpeg installati, dalla radice del checkout:

```bash
getent passwd flixit-trailer >/dev/null || sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin flixit-trailer
sudo install -d /opt/flixit-trailer
sudo install -m 0644 local-video/auto_trailer.py local-video/trailer_worker.py /opt/flixit-trailer/
sudo install -m 0644 local-video/trailer-deploy/flixit-trailer.service /etc/systemd/system/
sudo test -e /etc/flixit-trailer.env || sudo install -m 0600 /dev/null /etc/flixit-trailer.env
sudoedit /etc/flixit-trailer.env
```

Inserisci il segreto direttamente sul server insieme a questi valori.

```dotenv
FLIXIT_TRAILER_API_ORIGIN=https://flixit-backend.onrender.com
FLIXIT_TRAILER_BUNNY_HOST=vz-4dc8b930-fdd.b-cdn.net
FLIXIT_TRAILER_REFERER=https://doveguardarlo.eu/
FLIXIT_TRAILER_WORKER_TOKEN=
```

Copia `local-video/trailer-deploy/Caddyfile` in
`/etc/caddy/flixit-generated-trailers.Caddyfile` e importa il file all'interno
del blocco già esistente `video.doveguardarlo.eu`, prima del gestore generico.

```caddyfile
import /etc/caddy/flixit-generated-trailers.Caddyfile
```

Valida la configurazione e avvia il servizio.

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo systemctl daemon-reload
sudo systemctl enable --now flixit-trailer
sudo journalctl -u flixit-trailer -n 40 --no-pager
```

Usa un HLS VOD della libreria Bunny abbastanza lungo per la durata scelta. In
Studio controlla lo stato fino a «Trailer pronto», poi prova il trailer nella
scheda da Chrome. Verifica che il player permetta di saltare verso la fine del
trailer e che il pulsante «Guarda» apra il video completo.

Gli MP4 sono file pubblici sulla VM. Disattivare o rimuovere una sorgente la
esclude subito dalla scheda. Se serve ritirare anche l'URL precedente, rimuovi
il relativo MP4 da `/var/lib/flixit-trailer/public`. I file già prodotti
restano sul disco finché vengono rimossi.
