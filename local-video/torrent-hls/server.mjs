import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import WebTorrent from "webtorrent";

const {
  FLIXIT_TORRENT_REGISTRY,
  FLIXIT_TORRENT_API_ORIGIN,
  FLIXIT_TORRENT_HLS_TOKEN,
  FLIXIT_PLAYER_ORIGIN,
  FLIXIT_HLS_MAX_HEIGHT = "720",
  PORT = "8090",
} = process.env;
const api = FLIXIT_TORRENT_API_ORIGIN && new URL(FLIXIT_TORRENT_API_ORIGIN);
if (api && api.protocol !== "https:" &&
    !(api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) {
  throw new Error("L’API torrent deve essere raggiungibile via HTTPS");
}
if (!FLIXIT_PLAYER_ORIGIN || (!FLIXIT_TORRENT_REGISTRY && !(api && FLIXIT_TORRENT_HLS_TOKEN))) {
  throw new Error("Configurare l’origine del player e l’API del catalogo oppure il registro locale");
}
const registry = new Map(FLIXIT_TORRENT_REGISTRY
  ? Object.entries(JSON.parse(await readFile(FLIXIT_TORRENT_REGISTRY, "utf8")))
  : []);
const height = Number(FLIXIT_HLS_MAX_HEIGHT);
if (![720, 1080, 2160].includes(height)) throw new Error("Altezza HLS non valida");

async function findSource(hash) {
  if (registry.has(hash)) return registry.get(hash);
  if (!api || !FLIXIT_TORRENT_HLS_TOKEN) return null;
  const response = await fetch(new URL(`/api/internal/torrent-hls/${hash}`, api), {
    headers: { Authorization: `Bearer ${FLIXIT_TORRENT_HLS_TOKEN}` },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("API del catalogo non disponibile");
  return response.json();
}

function videoFile(files, entry) {
  if (entry.file) return files.find((file) => file.path === entry.file);
  const videos = files.filter((file) => /\.(mkv|mp4|m4v|webm|mov)$/i.test(file.name));
  const hint = String(entry.fileHint || "").toLowerCase();
  const candidates = hint ? videos.filter((file) => file.path.toLowerCase().includes(hint)) : videos;
  return candidates.sort((a, b) => b.length - a.length)[0];
}

const assetPattern = /^\/hls\/([a-f0-9]{40})\/(video\.m3u8|init\.mp4|video-\d+\.m4s)$/;
const mediaTypes = { m3u8: "application/vnd.apple.mpegurl", mp4: "video/mp4", m4s: "video/mp4" };
let active;

async function close(job) {
  if (job.closing) return job.closing;
  job.closing = (async () => {
    clearTimeout(job.idle);
    clearTimeout(job.startup);
    job.process?.kill();
    job.client?.destroy();
    await job.exited;
    if (job.directory) await rm(job.directory, { recursive: true, force: true });
    if (active === job) active = undefined;
  })();
  return job.closing;
}

function touch(job) {
  clearTimeout(job.idle);
  job.idle = setTimeout(() => void close(job), 120_000);
}

async function start(job, entry) {
  try {
    job.directory = await mkdtemp(join(tmpdir(), "flixit-hls-"));
    job.output = join(job.directory, "hls");
    await mkdir(job.output);
    if (job.closing) return;
    job.client = new WebTorrent({ maxConns: 20, natUpnp: false, natPmp: false, lsd: false });
    job.client.on("error", () => void close(job));
    job.startup = setTimeout(() => void close(job), 120_000);
    const torrent = job.client.add(entry.magnet, { path: join(job.directory, "torrent"), deselect: true });
    const [ready] = await Promise.race([
      once(job.client, "torrent"),
      once(torrent, "close").then(() => []),
    ]);
    if (job.closing) return;
    if (ready?.infoHash !== job.hash) throw new Error("Infohash inatteso");
    const file = videoFile(torrent.files, entry);
    if (!file) throw new Error("File video non presente nel torrent registrato");
    const hdr = entry.hdr ?? /hdr|\bpq\b/i.test(`${file.name} ${entry.quality || ""}`);
    const scale = `scale=-2:'trunc(min(ih,${height})/2)*2'`;
    const tonemap = "zscale=transfer=linear:npl=100,format=gbrpf32le,tonemap=mobius,zscale=primaries=bt709:transfer=bt709:matrix=bt709:range=limited";
    const filter = hdr ? `${tonemap},${scale},format=yuv420p` : `${scale},format=yuv420p`;
    job.process = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-i", "pipe:0",
      "-map", "0:V:0", "-map", "0:a:0?", "-vf", filter,
      "-c:v", "libx264", "-preset", "fast", "-profile:v", "main",
      "-force_key_frames", "expr:gte(t,n_forced*4)", "-sc_threshold", "0", "-bf", "0",
      "-c:a", "aac", "-profile:a", "aac_low", "-ac", "2", "-ar", "48000",
      "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "event",
      "-hls_segment_type", "fmp4", "-hls_flags", "independent_segments+temp_file",
      "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", "video-%03d.m4s",
      "video.m3u8",
    ], { cwd: job.output, stdio: ["pipe", "ignore", "inherit"] });
    job.exited = once(job.process, "close").catch(() => [1]);
    void pipeline(file.createReadStream(), job.process.stdin).catch(() => {});
    const [code] = await job.exited;
    if (code !== 0) void close(job);
  } catch (error) {
    console.error("Avvio HLS fallito:", error.message);
    void close(job);
  }
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", FLIXIT_PLAYER_ORIGIN);
  res.setHeader("Cache-Control", "no-store");
  const asset = assetPattern.exec(req.url || "");
  if (!asset || !["GET", "HEAD"].includes(req.method)) { res.writeHead(404).end(); return; }
  const [, hash, name] = asset;
  if (active?.closing || (active && active.hash !== hash)) { res.writeHead(503).end(); return; }
  if (!active && name === "video.m3u8" && req.method === "GET") {
    let entry;
    try {
      entry = await findSource(hash);
    } catch (error) {
      console.error("Ricerca della sorgente fallita:", error.message);
      res.writeHead(503).end();
      return;
    }
    if (!entry?.magnet?.startsWith("magnet:?")) { res.writeHead(404).end(); return; }
    if (active?.closing || (active && active.hash !== hash)) { res.writeHead(503).end(); return; }
    if (!active) {
      active = { hash };
      void start(active, entry);
    }
  }
  const job = active;
  if (!job) { res.writeHead(404).end(); return; }
  touch(job);
  const path = job.output && join(job.output, name);
  const file = path && await stat(path).catch(() => null);
  if (!file?.isFile()) {
    res.writeHead(name === "video.m3u8" ? 202 : 404, { "Retry-After": "2" }).end();
    return;
  }
  if (name === "video.m3u8") clearTimeout(job.startup);
  res.writeHead(200, {
    "Content-Type": mediaTypes[name.split(".").at(-1)],
    "Content-Length": file.size,
  });
  if (req.method === "HEAD") res.end();
  else void pipeline(createReadStream(path), res).catch(() => {});
});

server.listen(Number(PORT), "127.0.0.1");
