// @ts-nocheck
/**
 * Streaming WebTorrent per il player di FlixIT (modulo separato e disattivabile).
 *
 * - La libreria ufficiale (public/webtorrent-lib/webtorrent.bundle.js) si scarica solo qui,
 *   la prima volta che il player avvia una sorgente torrent.
 * - Il service worker ufficiale (sw.min.js) trasforma il file del torrent in un normale
 *   indirizzo /webtorrent/<infoHash>/<file>: il <video> del player lo riproduce come un MP4,
 *   con avanzamento e ritorno (richieste Range) e scaricando solo i pezzi necessari.
 * - Nessuna archiviazione permanente: i pezzi stanno in uno spazio temporaneo del browser
 *   (o in memoria), cancellato alla chiusura del player e comunque a ogni nuovo avvio.
 */
import { useEffect, useState } from "react";
import { API_URL } from "src/pages/detail/detailUtils";

const LIB_URL = "/webtorrent-lib/webtorrent.bundle.js";
const SW_URL = "/webtorrent-lib/sw.min.js";
const VIDEO_RE = /\.(mp4|m4v|webm|mkv|mov|ogv)$/i;
const METADATA_TIMEOUT_MS = 30000;

let clientPromise = null;

export function torrentSupported() {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && typeof RTCPeerConnection !== "undefined"
    && window.isSecureContext;
}

/** Sorgenti torrent autorizzate per un titolo (vuoto se la funzione è spenta). */
export async function fetchTorrentSources(mediaType, tmdbId, season, episode, signal) {
  const url = mediaType === "tv"
    ? `${API_URL}/api/public/torrent/tv/${tmdbId}/${season || 1}/${episode || 1}`
    : `${API_URL}/api/public/torrent/movie/${tmdbId}`;
  const res = await fetch(url, { signal, cache: "no-store", headers: { Accept: "application/json" } });
  if (!res.ok) return { enabled: false, sources: [] };
  const data = await res.json().catch(() => null);
  return { enabled: !!data?.enabled, sources: Array.isArray(data?.sources) ? data.sources : [] };
}

async function waitForController(registration) {
  await navigator.serviceWorker.ready;
  if (navigator.serviceWorker.controller) return;
  // Il worker chiama clients.claim(): attende che prenda il controllo della pagina.
  await new Promise((resolve) => {
    const done = () => { navigator.serviceWorker.removeEventListener("controllerchange", done); resolve(); };
    navigator.serviceWorker.addEventListener("controllerchange", done);
    window.setTimeout(done, 3000);
  });
}

async function getClient() {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const mod = await import(/* webpackIgnore: true */ LIB_URL);
    const WebTorrent = mod.default;
    const registration = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
    await waitForController(registration);
    const client = new WebTorrent({ maxConns: 55 });
    client.on("error", (err) => console.warn("[webtorrent]", err?.message || err));
    client.createServer({ controller: registration });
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

/**
 * Avvia una sorgente e restituisce l'indirizzo da dare al <video>.
 * onStatus riceve { phase, peers, speed, progress } per il caricamento.
 */
export async function startTorrentStream(source, { onStatus, signal } = {}) {
  const { client, MemoryChunkStore } = await getClient();
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");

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
      destroy: () => stopTorrent(torrent),
    };
  } catch (err) {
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
}

/** Vero se il titolo ha almeno una sorgente torrent autorizzata e la funzione è attiva. */
export function useTorrentAvailable(mediaType, tmdbId) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    setAvailable(false);
    if (!tmdbId || !torrentSupported()) return undefined;
    const controller = new AbortController();
    fetchTorrentSources(mediaType, tmdbId, 1, 1, controller.signal)
      .then((info) => setAvailable(info.enabled && info.sources.length > 0))
      .catch(() => {});
    return () => controller.abort();
  }, [mediaType, tmdbId]);
  return available;
}
