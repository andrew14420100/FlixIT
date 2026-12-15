// @ts-nocheck
/**
 * Streaming WebTorrent per il player di Dove Guardarlo (modulo separato e disattivabile).
 *
 * - La libreria ufficiale (public/webtorrent-lib/webtorrent.bundle.js) si scarica solo qui,
 *   la prima volta che il player avvia una sorgente torrent.
 * - Il service worker (flixit-sw.js, stessa logica di quello ufficiale) trasforma il file del torrent in un normale
 *   indirizzo /webtorrent/<infoHash>/<file>: il <video> del player lo riproduce come un MP4,
 *   con avanzamento e ritorno (richieste Range) e scaricando solo i pezzi necessari.
 * - Nessuna archiviazione permanente: i pezzi stanno in uno spazio temporaneo del browser
 *   (o in memoria), cancellato alla chiusura del player e comunque a ogni nuovo avvio.
 */
import { useEffect, useState } from "react";
import { API_URL } from "src/pages/detail/detailUtils";

const LIB_URL = "/webtorrent-lib/webtorrent.bundle.js";
const SW_URL = "/webtorrent-lib/flixit-sw.js"; // equivalente al worker ufficiale, vedi il file
const VIDEO_RE = /\.(mp4|m4v|webm|mkv|mov|ogv)$/i;
const METADATA_TIMEOUT_MS = 30000;

let clientPromise = null;
let activeStreams = 0; // riproduzioni in corso o in avvio in questa scheda

export function torrentSupported() {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && typeof RTCPeerConnection !== "undefined"
    && window.isSecureContext;
}

/** Sorgenti autorizzate per un titolo (vuoto se la funzione è spenta).
 *  Il token serve all'accesso anticipato: nelle prime 24 ore il backend
 *  dà le sorgenti solo a Unlimited/admin e agli altri risponde con
 *  early_access.locked (scheda visibile, Guarda bloccato con upsell). */
export async function fetchTorrentSources(mediaType, tmdbId, season, episode, signal) {
  const url = mediaType === "tv"
    ? `${API_URL}/api/public/torrent/tv/${tmdbId}/${season || 1}/${episode || 1}`
    : `${API_URL}/api/public/torrent/movie/${tmdbId}`;
  let token = null;
  try { token = localStorage.getItem("user_token"); } catch {}
  const res = await fetch(url, {
    signal, cache: "no-store",
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (res.status === 404) return { enabled: false, sources: [] };
  if (!res.ok) {
    // Errore del servizio: chi chiama deve poterlo distinguere da «nessuna sorgente».
    const error: Error & { status?: number } = new Error("Servizio sorgenti non disponibile");
    error.status = res.status;
    throw error;
  }
  const data = await res.json().catch(() => null);
  return {
    enabled: !!data?.enabled,
    sources: Array.isArray(data?.sources) ? data.sources : [],
    earlyAccess: data?.early_access || null,
  };
}

function controlledByOurWorker() {
  const url = navigator.serviceWorker.controller?.scriptURL || "";
  return url.endsWith(SW_URL);
}

async function waitForController() {
  await navigator.serviceWorker.ready;
  if (controlledByOurWorker()) return;
  // Il worker chiama skipWaiting() e clients.claim(): attende che prenda il controllo della
  // pagina (anche quando sostituisce una versione precedente del worker).
  await new Promise((resolve) => {
    const done = () => {
      if (!controlledByOurWorker()) return;
      navigator.serviceWorker.removeEventListener("controllerchange", done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", done);
      resolve();
    }, 8000);
    navigator.serviceWorker.addEventListener("controllerchange", done);
  });
  if (!controlledByOurWorker()) throw new Error("Il service worker del player non è attivo: ricarica la pagina.");
}

async function getClient() {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const mod = await import(/* webpackIgnore: true */ LIB_URL);
    const WebTorrent = mod.default;
    const registration = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
    await registration.update().catch(() => {});
    await waitForController();
    const client = new WebTorrent({ maxConns: 55 });
    client.on("error", (err) => console.warn("[webtorrent]", err?.message || err));
    client.createServer({ controller: registration });
    // Una scheda chiusa o lasciata non deve restare in ascolto (vedi shutdownClient).
    window.addEventListener("pagehide", shutdownClient, { once: true });
    return { client, MemoryChunkStore: mod.MemoryChunkStore };
  })();
  clientPromise.catch(() => { clientPromise = null; });
  return clientPromise;
}

function pickFile(torrent, hint) {
  const videos = torrent.files.filter((f) => VIDEO_RE.test(f.name));
  const hinted = hint ? videos.filter((f) => f.name.toLowerCase().includes(String(hint).toLowerCase())) : [];
  const pool = hinted.length ? hinted : videos;
  return pool.sort((a, b) => b.length - a.length)[0] || null;
}

/** Vero se il browser raggiunge direttamente la fonte (alcune reti o filtri la bloccano). */
async function reachable(url, ms = 4000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function fsaAvailable() {
  return !!globalThis.navigator?.storage?.getDirectory;
}

const torrentHlsOrigin = process.env.REACT_APP_TORRENT_HLS_ORIGIN;

export async function findTorrentHls(source, signal) {
  if (!torrentHlsOrigin || !/^[a-f0-9]{40}$/i.test(source.info_hash || "")) return null;
  try {
    const url = new URL("/hls/" + source.info_hash.toLowerCase() + "/video.m3u8", torrentHlsOrigin);
    const loopback = ["127.0.0.1", "localhost"].includes(url.hostname);
    if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) return null;
    const deadline = AbortSignal.timeout(90_000);
    const request = AbortSignal.any(signal ? [signal, deadline] : [deadline]);
    while (!request.aborted) {
      const response = await fetch(url, { signal: request, cache: "no-store" });
      if (response.status === 200) {
        await response.body?.cancel();
        return url.href;
      }
      if (response.status !== 202) return null;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return null;
}

/**
 * Avvia una sorgente e restituisce l'indirizzo da dare al <video>.
 * onStatus riceve { phase, peers, speed, progress } per il caricamento.
 */
export async function startTorrentStream(source, { onStatus, signal } = {}) {
  activeStreams++;
  let released = false;
  const release = () => { if (!released) { released = true; activeStreams = Math.max(0, activeStreams - 1); } };
  let client, MemoryChunkStore;
  try {
    ({ client, MemoryChunkStore } = await getClient());
  } catch (err) {
    release();
    throw err;
  }
  if (signal?.aborted) { release(); stopTorrent(null); throw new DOMException("aborted", "AbortError"); }

  // Fonte diretta se raggiungibile, altrimenti il ponte del nostro server (solo catalogo autorizzato).
  const direct = source.torrent_url ? await reachable(source.torrent_url) : true;
  const useRelay = !direct && source.has_relay;
  const torrentId = useRelay && source.relay_torrent_url
    ? API_URL + source.relay_torrent_url
    : (direct && source.torrent_url) || source.magnet;

  const existing = await client.get(source.info_hash || source.magnet);
  const torrent = existing || client.add(torrentId, {
    // Spazio temporaneo del browser (cancellato alla chiusura); in memoria se non disponibile.
    ...(fsaAvailable() ? {} : { store: MemoryChunkStore }),
    destroyStoreOnDestroy: true,
    deselect: true, // si scarica solo ciò che il player chiede (più un piccolo anticipo)
  });

  if (useRelay && source.relay_webseed) {
    const addSeed = () => { try { torrent.addWebSeed(API_URL + source.relay_webseed); } catch {} };
    if (torrent.ready || torrent.metadata) addSeed(); else torrent.once("metadata", addSeed);
  }
  const route = useRelay ? "relay" : "direct";

  const report = (phase) => onStatus?.({
    phase,
    peers: torrent.numPeers || 0,
    speed: torrent.downloadSpeed || 0,
    progress: torrent.progress || 0,
  });
  const ticker = window.setInterval(() => report(torrent.ready ? "buffering" : "metadata"), 1000);

  try {
    if (!torrent.ready) {
      await new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Nessun peer o web seed risponde: sorgente non disponibile.")), METADATA_TIMEOUT_MS);
        const onAbort = () => { window.clearTimeout(timer); reject(new DOMException("aborted", "AbortError")); };
        signal?.addEventListener("abort", onAbort, { once: true });
        torrent.once("ready", () => { window.clearTimeout(timer); resolve(); });
        torrent.once("error", (err) => { window.clearTimeout(timer); reject(err instanceof Error ? err : new Error(String(err))); });
      });
    }
    const file = pickFile(torrent, source.file_hint);
    if (!file) throw new Error("Il torrent non contiene un video riproducibile.");
    // Buffering intelligente: niente download completo in anticipo. Si scaricano solo i pezzi
    // che il player chiede (con l'anticipo gestito dalla libreria), anche dopo un salto.
    torrent.files.forEach((f) => { try { f.deselect(); } catch {} });
    // Buffering: i primi pezzi del file hanno la massima priorità per partire subito.
    const firstPieces = Math.ceil(Math.min(file.length, 4 * 1024 * 1024) / torrent.pieceLength);
    const startPiece = Math.floor(file.offset / torrent.pieceLength);
    torrent.critical(startPiece, startPiece + firstPieces);
    report("ready");
    return {
      url: file.streamURL,
      name: file.name,
      size: file.length,
      route,
      torrent,
      stats: () => ({
        peers: torrent.numPeers,
        downloadSpeed: torrent.downloadSpeed,
        uploadSpeed: torrent.uploadSpeed,
        downloaded: torrent.downloaded,
        uploaded: torrent.uploaded,
        progress: file.progress,
      }),
      destroy: () => { release(); stopTorrent(torrent); },
    };
  } catch (err) {
    release();
    stopTorrent(torrent);
    throw err;
  } finally {
    window.clearInterval(ticker);
  }
}

export function stopTorrent(torrent) {
  try {
    if (torrent && !torrent.destroyed) torrent.destroy({ destroyStore: true });
  } catch {}
  // Il client resta acceso (si spegne alla chiusura della scheda): le richieste di altre schede
  // non lo raggiungono più, perché flixit-sw.js chiede solo alla scheda che riproduce.
}

export function shutdownClient() {
  const pending = clientPromise;
  clientPromise = null;
  if (!pending) return;
  pending.then(({ client }) => {
    try { client.destroy(); } catch {}
  }).catch(() => {});
}

/** Vero se il titolo ha una sorgente disponibile per questo browser. */
export function useTorrentAvailable(mediaType, tmdbId) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    setAvailable(false);
    if (!tmdbId) return undefined;
    const controller = new AbortController();
    fetchTorrentSources(mediaType, tmdbId, 1, 1, controller.signal)
      .then((info) => {
        if (!controller.signal.aborted) {
          setAvailable(info.enabled && info.sources.some((source) => source.hls_url || torrentSupported()));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mediaType, tmdbId]);
  return available;
}
