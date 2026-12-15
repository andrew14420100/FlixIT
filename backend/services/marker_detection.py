"""Rilevamento automatico dei marker intro/recap/crediti.

Idea: sigla e tema dei titoli di coda sono lo stesso audio in ogni episodio.
Si scarica solo la variante HLS più leggera (primi ~8 minuti e ultimi ~4),
si estrae un fingerprint spettrale leggero (PCM mono 8 kHz, bande logaritmiche
+ delta temporale, un vettore ogni 0,5 s) e si cerca il segmento ripetuto tra
l'episodio e alcuni episodi di riferimento della stessa serie con matching
diagonale sulla matrice di similarità. Un segmento identico lungo decine di
secondi non capita per caso tra dialoghi diversi: soglie alte, niente salti
se il match non è convincente.

Regole di sicurezza/robustezza:
- si scaricano solo `hls_url` già presenti in `torrent_sources` (mai URL
  forniti dal client); playlist e segmenti devono essere https sullo stesso
  host della playlist master, niente host locali/IP privati, niente redirect;
- tetti su dimensione playlist/segmenti/download totale e timeout ovunque;
- una sola detection alla volta (worker singolo), trigger pubblici
  deduplicati e con throttle; gli errori sono loggati e non rompono le API;
- i marker manuali (anche cancellati a mano) non vengono mai sovrascritti
  dal trigger automatico: si riempiono solo i campi mancanti. Il rilevamento
  chiesto esplicitamente da Studio può ripopolare campi vuoti, mai sostituire
  valori manuali presenti.
- ffmpeg: PATH/FFMPEG_BIN, altrimenti il binario statico di imageio-ffmpeg
  (in requirements per Render, dove ffmpeg di sistema non è garantito).

Limiti noti: intro con audio diverso a ogni episodio (voce fuori campo sopra
la sigla, mix diversi) può non raggiungere la soglia; il recap è un'euristica
(0 -> inizio intro) e può includere un cold open; i confini sono precisi a
circa ±1-2 s (fade-in/out e musica sotto i dialoghi).
"""
from __future__ import annotations

import base64
import hashlib
import ipaddress
import logging
import os
import queue
import re
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional
from urllib.parse import urljoin, urlparse

import httpx
import numpy as np
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger("marker_detection")

HEAD_SECONDS = 480.0          # finestra iniziale analizzata (~8 minuti)
TAIL_SECONDS = 240.0          # finestra finale analizzata (~4 minuti)
SAMPLE_RATE = 8000
FRAME_HOP = 0.5               # un vettore fingerprint ogni 0,5 s
FRAME_WINDOW = 1.0
N_BANDS = 32
SIM_THRESHOLD = 0.78          # similarità coseno per frame "uguale"
MEAN_SIM_MIN = 0.84           # media minima sul segmento per accettarlo
DENSITY_MIN = 0.72            # frazione minima di frame uguali nel segmento
MAX_GAP_FRAMES = 2            # buchi tollerati dentro il segmento (1 s)
INTRO_MIN_SECONDS = 24.0
INTRO_MAX_SECONDS = 186.0
INTRO_START_MAX = 420.0       # la sigla deve iniziare entro 7 minuti
CREDITS_MIN_SECONDS = 14.0
CREDITS_MAX_SECONDS = 210.0
CREDITS_END_TOLERANCE = 75.0  # il tema crediti finisce vicino alla fine file
MAX_REFS = 4                  # episodi di riferimento per confronto
PUBLIC_THROTTLE = timedelta(hours=12)
MARKER_FIELDS = ("intro", "recap", "credits_start")


# --------------------------------------------------------------------------
# Fingerprint audio
# --------------------------------------------------------------------------

@dataclass
class EpisodeFeatures:
    head: np.ndarray                 # (frame, dim) normalizzati, da 0 a HEAD_SECONDS
    head_energy_db: np.ndarray
    tail: np.ndarray                 # ultimi TAIL_SECONDS
    tail_energy_db: np.ndarray
    duration: float
    tail_offset: float               # secondo assoluto di inizio finestra coda


_BAND_WEIGHTS = None


def _band_weights():
    """Matrice (bin FFT x bande) con bande logaritmiche 80-3800 Hz."""
    global _BAND_WEIGHTS
    if _BAND_WEIGHTS is not None:
        return _BAND_WEIGHTS
    n_fft = int(SAMPLE_RATE * FRAME_WINDOW)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SAMPLE_RATE)
    edges = np.logspace(np.log10(80), np.log10(3800), N_BANDS + 1)
    weights = np.zeros((len(freqs), N_BANDS), dtype=np.float32)
    band = np.searchsorted(edges, freqs, side="right") - 1
    valid = (band >= 0) & (band < N_BANDS)
    weights[np.flatnonzero(valid), band[valid]] = 1.0
    counts = weights.sum(axis=0)
    counts[counts == 0] = 1.0
    _BAND_WEIGHTS = weights / counts
    return _BAND_WEIGHTS


def features_from_pcm(pcm) -> tuple[np.ndarray, np.ndarray]:
    """PCM mono 8 kHz (bytes s16le o array int16) -> (fingerprint, energia dB/frame)."""
    if isinstance(pcm, (bytes, bytearray)):
        samples = np.frombuffer(bytes(pcm), dtype="<i2").astype(np.float32) / 32768.0
    else:
        samples = np.asarray(pcm, dtype=np.float32)
        if samples.size and np.max(np.abs(samples)) > 1.5:
            samples = samples / 32768.0
    window = int(SAMPLE_RATE * FRAME_WINDOW)
    hop = int(SAMPLE_RATE * FRAME_HOP)
    if samples.size < window:
        samples = np.pad(samples, (0, window - samples.size))
    n_frames = 1 + (samples.size - window) // hop
    weights = _band_weights()
    hann = np.hanning(window).astype(np.float32)
    bands = np.empty((n_frames, N_BANDS), dtype=np.float32)
    energy_db = np.empty(n_frames, dtype=np.float32)
    chunk = 240
    for start in range(0, n_frames, chunk):
        idx = start + np.arange(min(chunk, n_frames - start))
        frames = samples[idx[:, None] * hop + np.arange(window)[None, :]]
        rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
        energy_db[idx] = 20.0 * np.log10(rms + 1e-9)
        spectrum = np.fft.rfft(frames * hann, axis=1)
        power = (spectrum.real ** 2 + spectrum.imag ** 2).astype(np.float32)
        bands[idx] = np.log10(power @ weights + 1e-10)
    # Via il profilo medio dell'episodio (equalizzazione/voce): resta ciò che
    # distingue un istante dall'altro. Il delta temporale rende i dialoghi
    # diversi molto meno simili tra loro di una sigla identica.
    bands -= np.median(bands, axis=0, keepdims=True)
    delta = np.vstack([np.zeros((1, N_BANDS), dtype=np.float32), np.diff(bands, axis=0)])
    feats = np.hstack([bands, 0.7 * delta]).astype(np.float32)
    norms = np.linalg.norm(feats, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return feats / norms, energy_db


def _valid_mask(energy_db, n_frames):
    if energy_db is None:
        return np.ones(n_frames, dtype=bool)
    energy = np.asarray(energy_db, dtype=np.float32)
    if energy.size != n_frames:
        return np.ones(n_frames, dtype=bool)
    return energy > -55.0  # silenzio quasi totale: frame non confrontabile


# --------------------------------------------------------------------------
# Matching diagonale del segmento ripetuto
# --------------------------------------------------------------------------

def find_repeated_segments(a, b, *, min_seconds, max_seconds,
                           a_energy_db=None, b_energy_db=None, limit=8):
    """Segmenti (quasi) identici tra due fingerprint, dal più convincente.

    Ritorna dict con start/end in secondi in a e in b, mean_similarity,
    density e score. Il matching è diagonale: lo stesso audio compare con un
    offset costante tra i due episodi.
    """
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    if a.ndim != 2 or b.ndim != 2 or a.shape[1] != b.shape[1] or not len(a) or not len(b):
        return []
    sim = np.clip(a @ b.T, -1.0, 1.0)
    valid_a = _valid_mask(a_energy_db, len(a))
    valid_b = _valid_mask(b_energy_db, len(b))
    if not valid_a.all() or not valid_b.all():
        sim[~valid_a, :] = -1.0
        sim[:, ~valid_b] = -1.0
    min_frames = max(2, int(round(min_seconds / FRAME_HOP)))
    max_frames = int(round(max_seconds / FRAME_HOP))
    n, m = sim.shape
    candidates = []
    for d in range(-(m - 1), n):  # d = indice in a - indice in b
        diag = np.diagonal(sim, offset=-d)
        if len(diag) < min_frames:
            continue
        matches = np.flatnonzero(diag >= SIM_THRESHOLD)
        if len(matches) < min_frames * DENSITY_MIN:
            continue
        i0, j0 = max(d, 0), max(-d, 0)
        # Gruppi di match separati da buchi <= MAX_GAP_FRAMES.
        splits = np.flatnonzero(np.diff(matches) > MAX_GAP_FRAMES + 1)
        groups = np.split(matches, splits + 1)
        for group in groups:
            if len(group) < 2:
                continue
            start, end = int(group[0]), int(group[-1]) + 1  # end esclusivo
            span = end - start
            if span < min_frames or span > max_frames:
                continue
            density = len(group) / span
            if density < DENSITY_MIN:
                continue
            mean_sim = float(np.mean(diag[start:end]))
            if mean_sim < MEAN_SIM_MIN:
                continue
            candidates.append({
                "a_start": (i0 + start) * FRAME_HOP,
                "a_end": (i0 + end) * FRAME_HOP,
                "b_start": (j0 + start) * FRAME_HOP,
                "b_end": (j0 + end) * FRAME_HOP,
                "mean_similarity": mean_sim,
                "density": float(density),
                "score": span * FRAME_HOP * mean_sim * density,
            })
    candidates.sort(key=lambda c: c["score"], reverse=True)
    kept = []
    for cand in candidates:
        if any(abs(cand["a_start"] - other["a_start"]) <= 3.0 for other in kept):
            continue
        kept.append(cand)
        if len(kept) >= limit:
            break
    return kept


def _confidence(mean_sim, refs, duration):
    conf = 0.60 + 0.35 * min(1.0, max(0.0, (mean_sim - 0.82) / 0.16))
    conf += 0.03 * max(0, refs - 1)
    if duration < 35:
        conf -= 0.05
    return round(min(0.98, max(0.5, conf)), 3)


def _cluster(candidates):
    """Raggruppa candidati da episodi di riferimento diversi che indicano lo
    stesso segmento (inizio entro 4 s): più riferimenti concordi = più fiducia."""
    best = None
    for seed in candidates:
        by_ref = {}
        for cand in candidates:
            if abs(cand["a_start"] - seed["a_start"]) <= 4.0 \
                    and abs(cand["a_end"] - seed["a_end"]) <= 6.0:
                ref = cand["ref_index"]
                if ref not in by_ref or cand["score"] > by_ref[ref]["score"]:
                    by_ref[ref] = cand
        group = list(by_ref.values())
        start = float(np.median([c["a_start"] for c in group]))
        end = float(np.median([c["a_end"] for c in group]))
        mean_sim = float(np.mean([c["mean_similarity"] for c in group]))
        score = (end - start) * mean_sim * (1.0 + 0.2 * (len(group) - 1))
        if best is None or score > best["score"]:
            best = {"start": start, "end": end, "mean_similarity": mean_sim,
                    "refs": len(group), "score": score}
    return best


def detect_intro(target_head, ref_heads, target_energy_db=None, ref_energies_db=None):
    """Intro: segmento ripetuto 24-186 s che inizia entro i primi 7 minuti."""
    candidates = []
    for index, ref in enumerate(ref_heads):
        energy = (ref_energies_db or [None] * len(ref_heads))[index]
        for cand in find_repeated_segments(
                target_head, ref, min_seconds=INTRO_MIN_SECONDS,
                max_seconds=INTRO_MAX_SECONDS,
                a_energy_db=target_energy_db, b_energy_db=energy):
            if cand["a_start"] <= INTRO_START_MAX and cand["b_start"] <= INTRO_START_MAX:
                candidates.append({**cand, "ref_index": index})
    cluster = _cluster(candidates)
    if not cluster:
        return None
    return {"start": round(cluster["start"], 1), "end": round(cluster["end"], 1),
            "confidence": _confidence(cluster["mean_similarity"], cluster["refs"],
                                      cluster["end"] - cluster["start"]),
            "refs": cluster["refs"], "mean_similarity": round(cluster["mean_similarity"], 3)}


def detect_credits(target: EpisodeFeatures, refs):
    """Crediti: segmento ripetuto in coda che finisce vicino alla fine file.

    `refs` è una lista di EpisodeFeatures degli episodi di riferimento.
    """
    candidates = []
    for index, ref in enumerate(refs):
        for cand in find_repeated_segments(
                target.tail, ref.tail, min_seconds=CREDITS_MIN_SECONDS,
                max_seconds=CREDITS_MAX_SECONDS,
                a_energy_db=target.tail_energy_db, b_energy_db=ref.tail_energy_db):
            a_end_abs = target.tail_offset + cand["a_end"]
            b_end_abs = ref.tail_offset + cand["b_end"]
            # Il tema deve chiudere (quasi) l'episodio in entrambi, e non deve
            # essere tagliato dall'inizio della finestra di coda.
            if cand["a_start"] < 4.0 or cand["b_start"] < 4.0:
                continue
            if a_end_abs < target.duration - CREDITS_END_TOLERANCE:
                continue
            if b_end_abs < ref.duration - CREDITS_END_TOLERANCE:
                continue
            candidates.append({**cand, "ref_index": index})
    cluster = _cluster(candidates)
    if not cluster:
        return None
    credits_start = target.tail_offset + cluster["start"]
    if credits_start <= 0 or credits_start >= target.duration:
        return None
    return {"credits_start": round(float(credits_start), 1),
            "confidence": _confidence(cluster["mean_similarity"], cluster["refs"],
                                      cluster["end"] - cluster["start"]),
            "refs": cluster["refs"], "mean_similarity": round(cluster["mean_similarity"], 3)}


# --------------------------------------------------------------------------
# Download HLS controllato (solo URL già in DB, stesso host, tetti ovunque)
# --------------------------------------------------------------------------

def _validate_https_url(url, expected_host=None):
    parsed = urlparse(str(url or ""))
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or parsed.username is not None \
            or parsed.port not in (None, 443) or any(c.isspace() for c in str(url)):
        raise ValueError("URL HLS non valido")
    if host in ("localhost",) or host.endswith((".local", ".internal", ".lan")):
        raise ValueError("Host HLS locale non consentito")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and not ip.is_global:
        raise ValueError("Host HLS non pubblico")
    if expected_host and host != expected_host:
        raise ValueError("Segmento HLS su host diverso dalla playlist")
    return parsed


def parse_master_playlist(text, base_url):
    """Varianti (bandwidth, altezza, url) e rendizioni audio separate."""
    variants, audio = [], []
    lines = [line.strip() for line in str(text).splitlines()]
    for i, line in enumerate(lines):
        if line.startswith("#EXT-X-MEDIA:") and "TYPE=AUDIO" in line:
            uri = re.search(r'URI="([^"]+)"', line)
            if uri:
                audio.append(urljoin(base_url, uri.group(1)))
        elif line.startswith("#EXT-X-STREAM-INF:"):
            bandwidth = re.search(r"BANDWIDTH=(\d+)", line)
            resolution = re.search(r"RESOLUTION=\d+x(\d+)", line)
            for nxt in lines[i + 1:]:
                if nxt and not nxt.startswith("#"):
                    variants.append({
                        "bandwidth": int(bandwidth.group(1)) if bandwidth else 0,
                        "height": int(resolution.group(1)) if resolution else 0,
                        "url": urljoin(base_url, nxt),
                    })
                    break
    return variants, audio


def parse_media_playlist(text, base_url):
    """Segmenti [(durata, url)], init segment fMP4, durata totale, VOD?"""
    segments, init_url, pending = [], None, None
    ended = False
    for raw in str(text).splitlines():
        line = raw.strip()
        if line.startswith("#EXT-X-MAP:"):
            uri = re.search(r'URI="([^"]+)"', line)
            if uri:
                init_url = urljoin(base_url, uri.group(1))
        elif line.startswith("#EXTINF:"):
            try:
                pending = float(line[len("#EXTINF:"):].split(",")[0])
            except ValueError:
                pending = None
        elif line == "#EXT-X-ENDLIST":
            ended = True
        elif line and not line.startswith("#"):
            if pending is not None and pending > 0:
                segments.append((pending, urljoin(base_url, line)))
            pending = None
    return {"segments": segments, "init_url": init_url,
            "duration": sum(d for d, _ in segments), "ended": ended}


def _fetch_text(client, url, host, max_bytes=2 * 1024 * 1024):
    _validate_https_url(url, host)
    with client.stream("GET", url) as res:
        if res.status_code != 200:
            raise RuntimeError(f"playlist HLS HTTP {res.status_code}")
        body = bytearray()
        for chunk in res.iter_bytes(65536):
            body.extend(chunk)
            if len(body) > max_bytes:
                raise RuntimeError("playlist HLS troppo grande")
    return body.decode("utf-8", "replace")


def _download(client, urls, host, budget):
    """Scarica gli URL in ordine rispettando il tetto totale; ritorna i bytes."""
    out = bytearray()
    for url in urls:
        _validate_https_url(url, host)
        with client.stream("GET", url) as res:
            if res.status_code != 200:
                raise RuntimeError(f"segmento HLS HTTP {res.status_code}")
            segment_bytes = 0
            for chunk in res.iter_bytes(262144):
                segment_bytes += len(chunk)
                if segment_bytes > 48 * 1024 * 1024 or len(out) + len(chunk) > budget:
                    raise RuntimeError("download HLS oltre il tetto consentito")
                out.extend(chunk)
    return bytes(out)


def _segments_covering(segments, start, end):
    """Segmenti che coprono [start, end] e secondo assoluto del primo."""
    chosen, cursor, first_start = [], 0.0, None
    for duration, url in segments:
        seg_end = cursor + duration
        if seg_end > start and cursor < end:
            if first_start is None:
                first_start = cursor
            chosen.append(url)
        cursor = seg_end
    return chosen, (first_start if first_start is not None else start)


def ffmpeg_exe():
    candidates = [os.environ.get("FFMPEG_BIN", "").strip(), shutil.which("ffmpeg") or "",
                  "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"]
    for path in candidates:
        if path and os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    try:
        import imageio_ffmpeg
        path = imageio_ffmpeg.get_ffmpeg_exe()
        if path and os.path.isfile(path):
            return path
    except Exception:
        pass
    return None


def _decode_pcm(ffmpeg, media_bytes, max_seconds):
    proc = subprocess.run(
        [ffmpeg, "-v", "error", "-i", "pipe:0", "-vn", "-ac", "1",
         "-ar", str(SAMPLE_RATE), "-t", str(max_seconds + 5),
         "-f", "s16le", "pipe:1"],
        input=media_bytes, capture_output=True, timeout=240)
    if proc.returncode != 0 or len(proc.stdout) < SAMPLE_RATE * 2 * 10:
        raise RuntimeError("ffmpeg non è riuscito a decodificare l'audio HLS")
    return proc.stdout


def extract_episode_features(hls_url) -> EpisodeFeatures:
    """Scarica testa+coda dalla variante più leggera e ne fa il fingerprint."""
    parsed = _validate_https_url(hls_url)
    if not parsed.path.lower().endswith(".m3u8"):
        raise ValueError("hls_url non è una playlist .m3u8")
    host = parsed.hostname.lower()
    ffmpeg = ffmpeg_exe()
    if not ffmpeg:
        raise RuntimeError("ffmpeg non disponibile sul server (imageio-ffmpeg mancante)")
    budget = int(float(os.environ.get("MARKER_DETECTION_MAX_MB", "160")) * 1024 * 1024)
    timeout = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)
    headers = {"User-Agent": "DoveGuardarlo-marker-detection/1.0"}
    # trust_env=False: niente proxy da variabili d'ambiente (SSRF e sorprese).
    with httpx.Client(timeout=timeout, follow_redirects=False, headers=headers,
                      trust_env=False) as client:
        master = _fetch_text(client, hls_url, host)
        variants, audio_renditions = parse_master_playlist(master, hls_url)
        if audio_renditions:
            media_url = audio_renditions[0]  # solo audio: download minimo
        elif variants:
            media_url = min(variants, key=lambda v: (v["bandwidth"] or 10 ** 12,
                                                     v["height"] or 10 ** 6))["url"]
        else:
            media_url = hls_url  # già una media playlist
        media = parse_media_playlist(
            master if media_url == hls_url else _fetch_text(client, media_url, host),
            media_url)
        segments, duration = media["segments"], media["duration"]
        if not segments or duration < 120:
            raise RuntimeError("playlist HLS senza segmenti o episodio troppo corto")
        if not media["ended"]:
            raise RuntimeError("playlist HLS non VOD (manca EXT-X-ENDLIST)")
        init = [media["init_url"]] if media["init_url"] else []
        tail_start = max(0.0, duration - TAIL_SECONDS)
        if duration <= HEAD_SECONDS + TAIL_SECONDS:
            urls, _ = _segments_covering(segments, 0.0, duration)
            pcm = _decode_pcm(ffmpeg, _download(client, init + urls, host, budget), duration)
            head_pcm = pcm[:int(HEAD_SECONDS * SAMPLE_RATE) * 2]
            tail_pcm = pcm[int(tail_start * SAMPLE_RATE) * 2:]
            tail_offset = tail_start
        else:
            head_urls, _ = _segments_covering(segments, 0.0, HEAD_SECONDS)
            tail_urls, tail_offset = _segments_covering(segments, tail_start, duration)
            head_media = _download(client, init + head_urls, host, budget)
            head_pcm = _decode_pcm(ffmpeg, head_media, HEAD_SECONDS)
            tail_media = _download(client, init + tail_urls, host,
                                   max(0, budget - len(head_media)))
            tail_pcm = _decode_pcm(ffmpeg, tail_media, TAIL_SECONDS + 30)
    head, head_energy = features_from_pcm(head_pcm)
    tail, tail_energy = features_from_pcm(tail_pcm)
    return EpisodeFeatures(head=head, head_energy_db=head_energy, tail=tail,
                           tail_energy_db=tail_energy, duration=float(duration),
                           tail_offset=float(tail_offset))


# --------------------------------------------------------------------------
# Cache fingerprint su DB (evita di riscaricare gli episodi di riferimento)
# --------------------------------------------------------------------------

def _pack_features(feats):
    return base64.b64encode(np.clip(np.round(feats * 64), -127, 127).astype(np.int8).tobytes()).decode()


def _unpack_features(text, dim):
    raw = np.frombuffer(base64.b64decode(text), dtype=np.int8).astype(np.float32) / 64.0
    if raw.size % dim:
        raise ValueError("fingerprint in cache non valido")
    feats = raw.reshape(-1, dim)
    norms = np.linalg.norm(feats, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return feats / norms


def _pack_energy(energy):
    return base64.b64encode(np.clip(np.round(energy), -120, 0).astype(np.int8).tobytes()).decode()


def _unpack_energy(text):
    return np.frombuffer(base64.b64decode(text), dtype=np.int8).astype(np.float32)


def cached_episode_features(db, source, memory_cache=None):
    """Fingerprint da cache memoria/DB, altrimenti download + salvataggio."""
    key = (source["tmdb_id"], source["season"], source["episode"])
    url_hash = hashlib.sha256(source["hls_url"].encode()).hexdigest()[:16]
    if memory_cache is not None and (key, url_hash) in memory_cache:
        return memory_cache[(key, url_hash)]
    col = db["marker_fingerprints"]
    doc_key = {"tmdb_id": key[0], "season": key[1], "episode": key[2], "url_hash": url_hash}
    features = None
    try:
        doc = col.find_one(doc_key)
        if doc and doc.get("version") == 1:
            dim = int(doc["dim"])
            features = EpisodeFeatures(
                head=_unpack_features(doc["head"], dim),
                head_energy_db=_unpack_energy(doc["head_energy"]),
                tail=_unpack_features(doc["tail"], dim),
                tail_energy_db=_unpack_energy(doc["tail_energy"]),
                duration=float(doc["duration"]), tail_offset=float(doc["tail_offset"]))
    except Exception:
        logger.exception("cache fingerprint illeggibile per %s", key)
        features = None
    if features is None:
        features = extract_episode_features(source["hls_url"])
        try:
            col.update_one(doc_key, {"$set": {
                **doc_key, "version": 1, "dim": int(features.head.shape[1]),
                "head": _pack_features(features.head),
                "head_energy": _pack_energy(features.head_energy_db),
                "tail": _pack_features(features.tail),
                "tail_energy": _pack_energy(features.tail_energy_db),
                "duration": features.duration, "tail_offset": features.tail_offset,
                "created_at": datetime.now(timezone.utc)}}, upsert=True)
        except Exception:
            logger.exception("salvataggio cache fingerprint fallito per %s", key)
    if memory_cache is not None:
        memory_cache[(key, url_hash)] = features
    return features


# --------------------------------------------------------------------------
# Sorgenti e logica di riempimento (mai sovrascrivere i manuali)
# --------------------------------------------------------------------------

def series_sources(db, tmdb_id, season=None):
    """Una sorgente HLS abilitata per episodio, ordinata per stagione/episodio."""
    query = {"media_type": "tv", "tmdb_id": int(tmdb_id), "enabled": True,
             "hls_url": {"$type": "string", "$ne": ""},
             "bunny_state": {"$nin": ["pending", "removed"]}}
    if season is not None:
        query["season"] = int(season)
    fields = {"_id": 0, "tmdb_id": 1, "season": 1, "episode": 1,
              "hls_url": 1, "quality": 1}
    cursor = db["torrent_sources"].find(query, fields)
    try:
        cursor = cursor.limit(2000)
    except Exception:
        pass
    by_episode = {}
    for row in cursor:
        season_no, episode_no = row.get("season"), row.get("episode")
        if not (isinstance(season_no, int) and season_no > 0
                and isinstance(episode_no, int) and episode_no > 0):
            continue
        try:
            _validate_https_url(row.get("hls_url"))
            if not urlparse(row["hls_url"]).path.lower().endswith(".m3u8"):
                continue
        except ValueError:
            continue
        height_match = re.fullmatch(r"(\d{3,4})p", str(row.get("quality") or "").lower())
        height = int(height_match.group(1)) if height_match else 10 ** 6
        key = (season_no, episode_no)
        if key not in by_episode or height < by_episode[key][0]:
            by_episode[key] = (height, {"tmdb_id": int(tmdb_id), "season": season_no,
                                        "episode": episode_no, "hls_url": row["hls_url"]})
    return [by_episode[key][1] for key in sorted(by_episode)]


def _field_source(doc, field):
    raw = ((doc or {}).get("sources") or {}).get(field) or {}
    return raw.get("source") if isinstance(raw, dict) else None


def _settled(doc, field):
    """Valore presente, oppure campo cancellato/impostato a mano: non toccare."""
    return bool((doc or {}).get(field)) or _field_source(doc, field) == "manual"


def _needed(doc, field, force):
    if (doc or {}).get(field):
        return False
    return force or not _settled(doc, field)


def needs_detection(doc, season, episode):
    """Vero se il trigger pubblico ha qualcosa da riempire."""
    if not _settled(doc, "intro") or not _settled(doc, "credits_start"):
        return True
    intro = (doc or {}).get("intro") or {}
    return (not _settled(doc, "recap") and _field_source(doc, "intro") == "auto"
            and 25 <= float(intro.get("start") or 0) <= 150
            and (episode > 1 or season > 1))


def _select_refs(target, sources, limit=MAX_REFS):
    others = [s for s in sources
              if (s["season"], s["episode"]) != (target["season"], target["episode"])]
    others.sort(key=lambda s: (s["season"] != target["season"],
                               abs(s["season"] - target["season"]),
                               abs(s["episode"] - target["episode"])))
    return others[:limit + 2]  # qualche scorta se un download fallisce


def detect_episode(db, tmdb_id, season, episode, *, force=False,
                   memory_cache=None, feature_provider=None):
    """Rileva e salva i marker mancanti di un episodio. Non solleva eccezioni."""
    result = {"tmdb_id": tmdb_id, "season": season, "episode": episode,
              "status": "skipped", "intro": None, "recap": None, "credits_start": None}
    col = db["episode_markers"]
    key = {"tmdb_id": tmdb_id, "season": season, "episode": episode}
    try:
        doc = col.find_one(key) or {}
        need_intro = _needed(doc, "intro", force)
        need_credits = _needed(doc, "credits_start", force)
        updates, sources = {}, dict(doc.get("sources") or {})
        detected_at = datetime.now(timezone.utc).isoformat()

        if need_intro or need_credits:
            sources_rows = series_sources(db, tmdb_id)
            target = next((s for s in sources_rows
                           if s["season"] == season and s["episode"] == episode), None)
            if target is None or len(sources_rows) < 2:
                result["status"] = "insufficient_sources"
                return result
            col.update_one(key, {"$set": {**key,
                                          "auto_attempted_at": datetime.now(timezone.utc),
                                          "auto_status": "running"}}, upsert=True)
            provider = feature_provider or (
                lambda source: cached_episode_features(db, source, memory_cache))
            target_feats = provider(target)
            ref_feats = []
            for ref in _select_refs(target, sources_rows):
                if len(ref_feats) >= MAX_REFS:
                    break
                try:
                    ref_feats.append(provider(ref))
                except Exception:
                    logger.exception("fingerprint riferimento %s fallito",
                                     (ref["season"], ref["episode"]))
            if not ref_feats:
                raise RuntimeError("nessun episodio di riferimento analizzabile")
            intro = detect_intro(target_feats.head, [f.head for f in ref_feats],
                                 target_feats.head_energy_db,
                                 [f.head_energy_db for f in ref_feats]) if need_intro else None
            credits = detect_credits(target_feats, ref_feats) if need_credits else None
            if intro and credits and credits["credits_start"] <= intro["end"] + 60:
                credits = None  # incoerente: meglio nessun countdown che uno sbagliato
            if intro:
                updates["intro"] = {"start": intro["start"], "end": intro["end"]}
                sources["intro"] = {"source": "auto", "confidence": intro["confidence"],
                                    "detected_at": detected_at}
                result["intro"] = updates["intro"]
            if credits:
                updates["credits_start"] = credits["credits_start"]
                sources["credits_start"] = {"source": "auto",
                                            "confidence": credits["confidence"],
                                            "detected_at": detected_at}
                result["credits_start"] = credits["credits_start"]

        # Recap euristico: dall'inizio all'inizio intro. Può includere un cold
        # open: confidenza media dichiarata, l'admin può correggerlo in Studio.
        intro_value = updates.get("intro") or doc.get("intro")
        intro_is_auto = "intro" in updates or _field_source(doc, "intro") == "auto" or force
        if intro_value and intro_is_auto and _needed(doc, "recap", force) \
                and 25 <= float(intro_value.get("start") or 0) <= 150 \
                and (episode > 1 or season > 1):
            updates["recap"] = {"start": 0.0, "end": float(intro_value["start"])}
            sources["recap"] = {"source": "auto", "confidence": 0.55,
                                "detected_at": detected_at}
            result["recap"] = updates["recap"]

        if updates:
            # Rileggi e scrivi solo campi ancora liberi: un salvataggio manuale
            # arrivato durante l'analisi vince sempre.
            current = col.find_one(key) or {}
            final = {field: value for field, value in updates.items()
                     if _needed(current, field, force)}
            if final:
                final_sources = dict(current.get("sources") or {})
                for field in final:
                    final_sources[field] = sources[field]
                guard = {field: current.get(field) for field in final}
                col.update_one({**key, **guard},
                               {"$set": {**final, "sources": final_sources,
                                         "auto_status": "detected",
                                         "updated_at": datetime.now(timezone.utc)}},
                               upsert=False)
            result["status"] = "detected" if final else "skipped"
        else:
            if need_intro or need_credits:
                col.update_one(key, {"$set": {"auto_status": "no_match"}})
                result["status"] = "no_match"
        return result
    except Exception as exc:
        logger.exception("rilevamento marker %s fallito", (tmdb_id, season, episode))
        try:
            col.update_one(key, {"$set": {"auto_status": "error",
                                          "auto_error": str(exc)[:300]}})
        except Exception:
            pass
        result["status"] = "error"
        result["error"] = str(exc)[:300]
        return result


def detect_scope(db, tmdb_id, season=None, *, force=True):
    """Tutti gli episodi di una stagione (o dell'intera serie), in sequenza."""
    rows = series_sources(db, tmdb_id, season)
    memory_cache = {}
    summary = {"tmdb_id": tmdb_id, "season": season, "episodes": len(rows),
               "detected": 0, "no_match": 0, "skipped": 0, "errors": 0, "results": []}
    for row in rows:
        res = detect_episode(db, tmdb_id, row["season"], row["episode"],
                             force=force, memory_cache=memory_cache)
        summary["results"].append(res)
        if res["status"] == "detected":
            summary["detected"] += 1
        elif res["status"] == "no_match":
            summary["no_match"] += 1
        elif res["status"] == "error":
            summary["errors"] += 1
        else:
            summary["skipped"] += 1
    return summary


def detect_catalog(db, limit_series=10):
    """Prime `limit_series` serie del catalogo con almeno 2 episodi.

    Non forza i campi cancellati a mano (force=False): è un'operazione larga.
    """
    cursor = db["torrent_sources"].find(
        {"media_type": "tv", "enabled": True,
         "hls_url": {"$type": "string", "$ne": ""},
         "bunny_state": {"$nin": ["pending", "removed"]}},
        {"_id": 0, "tmdb_id": 1})
    try:
        cursor = cursor.limit(5000)
    except Exception:
        pass
    seen, order = set(), []
    for row in cursor:
        tmdb_id = row.get("tmdb_id")
        if isinstance(tmdb_id, int) and tmdb_id > 0 and tmdb_id not in seen:
            seen.add(tmdb_id)
            order.append(tmdb_id)
    summary = {"series": 0, "episodes": 0, "detected": 0, "no_match": 0,
               "skipped": 0, "errors": 0}
    for tmdb_id in order:
        if summary["series"] >= limit_series:
            break
        if len(series_sources(db, tmdb_id)) < 2:
            continue
        part = detect_scope(db, tmdb_id, force=False)
        summary["series"] += 1
        for field in ("episodes", "detected", "no_match", "skipped", "errors"):
            summary[field] += part[field]
    return summary


# --------------------------------------------------------------------------
# Coda background: un solo worker, deduplica e throttle in memoria
# --------------------------------------------------------------------------

class DetectionManager:
    def __init__(self):
        self._queue = queue.Queue()
        self._lock = threading.Lock()
        self._active = set()
        self._last_enqueue = {}
        self._recent = []
        self._thread = None

    def enqueue(self, key, fn: Callable, *, force=False, min_interval=3600.0):
        now = time.monotonic()
        with self._lock:
            if key in self._active:
                return "already_queued"
            if not force and now - self._last_enqueue.get(key, -1e18) < min_interval:
                return "throttled"
            self._active.add(key)
            self._last_enqueue[key] = now
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._worker, daemon=True,
                                                name="marker-detection")
                self._thread.start()
        self._queue.put((key, fn))
        return "queued"

    def _worker(self):
        while True:
            key, fn = self._queue.get()
            started = datetime.now(timezone.utc)
            entry = {"key": key, "state": "running", "started_at": started.isoformat()}
            try:
                result = fn()
                entry["state"] = "done"
                if isinstance(result, dict):
                    entry["result"] = {k: v for k, v in result.items() if k != "results"}
            except Exception as exc:  # detect_* già cattura; rete di sicurezza
                logger.exception("job rilevamento marker %s fallito", key)
                entry["state"] = "error"
                entry["error"] = str(exc)[:300]
            entry["finished_at"] = datetime.now(timezone.utc).isoformat()
            with self._lock:
                self._active.discard(key)
                self._recent = ([entry] + self._recent)[:20]
            self._queue.task_done()

    def status(self):
        with self._lock:
            return {"active": sorted(self._active), "recent": list(self._recent)}


MANAGER = DetectionManager()


def detection_enabled():
    return os.environ.get("MARKER_DETECTION", "").strip().lower() not in ("0", "off", "false", "no")


def maybe_trigger_episode(db, doc, tmdb_id, season, episode):
    """Trigger dal GET pubblico: immediato, deduplicato, mai bloccante."""
    if not detection_enabled():
        return "disabled"
    if not needs_detection(doc, season, episode):
        return "complete"
    attempted = (doc or {}).get("auto_attempted_at")
    if isinstance(attempted, str):
        try:
            attempted = datetime.fromisoformat(attempted)
        except ValueError:
            attempted = None
    if isinstance(attempted, datetime):
        if attempted.tzinfo is None:
            attempted = attempted.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) - attempted < PUBLIC_THROTTLE:
            return "throttled"
    # Servono l'episodio stesso e almeno un altro episodio della serie.
    cursor = db["torrent_sources"].find(
        {"media_type": "tv", "tmdb_id": int(tmdb_id), "enabled": True,
         "hls_url": {"$type": "string", "$ne": ""},
         "bunny_state": {"$nin": ["pending", "removed"]}},
        {"_id": 0, "season": 1, "episode": 1})
    try:
        cursor = cursor.limit(500)
    except Exception:
        pass
    episodes = set()
    for row in cursor:
        if isinstance(row.get("season"), int) and isinstance(row.get("episode"), int):
            episodes.add((row["season"], row["episode"]))
            if (season, episode) in episodes and len(episodes) >= 2:
                break
    if (season, episode) not in episodes or len(episodes) < 2:
        return "insufficient_sources"
    return MANAGER.enqueue(
        f"episode:{tmdb_id}:{season}:{episode}",
        lambda: detect_episode(db, tmdb_id, season, episode, force=False))


# --------------------------------------------------------------------------
# Rotte admin (permesso catalog_edit via prefissi /api/admin/tv e /studio)
# --------------------------------------------------------------------------

class DetectCatalogIn(BaseModel):
    limit_series: int = Field(default=10, ge=1, le=50)


def register_marker_detection(router, db, get_current_admin):
    @router.post("/api/admin/tv/{tmdb_id}/season/{season}/markers/detect")
    def detect_season(tmdb_id: int, season: int, _admin=Depends(get_current_admin)):
        if tmdb_id <= 0 or season <= 0:
            raise HTTPException(422, "Serie o stagione non valida")
        rows = series_sources(db, tmdb_id, season)
        if len(series_sources(db, tmdb_id)) < 2 or not rows:
            raise HTTPException(409, "Servono almeno due episodi con sorgente HLS")
        status = MANAGER.enqueue(
            f"season:{tmdb_id}:{season}",
            lambda: detect_scope(db, tmdb_id, season, force=True), force=True)
        return {"status": status, "scope": "season", "tmdb_id": tmdb_id,
                "season": season, "episodes": len(rows)}

    @router.post("/api/admin/tv/{tmdb_id}/markers/detect-all")
    def detect_series(tmdb_id: int, _admin=Depends(get_current_admin)):
        if tmdb_id <= 0:
            raise HTTPException(422, "Serie non valida")
        rows = series_sources(db, tmdb_id)
        if len(rows) < 2:
            raise HTTPException(409, "Servono almeno due episodi con sorgente HLS")
        status = MANAGER.enqueue(
            f"series:{tmdb_id}",
            lambda: detect_scope(db, tmdb_id, force=True), force=True)
        return {"status": status, "scope": "series", "tmdb_id": tmdb_id,
                "episodes": len(rows)}

    @router.post("/api/admin/studio/markers/detect-all")
    def detect_all_catalog(data: Optional[DetectCatalogIn] = None,
                           _admin=Depends(get_current_admin)):
        status = MANAGER.enqueue(
            "catalog",
            lambda: detect_catalog(db, (data or DetectCatalogIn()).limit_series),
            force=True)
        return {"status": status, "scope": "catalog",
                "limit_series": (data or DetectCatalogIn()).limit_series}

    @router.get("/api/admin/studio/markers/detect/status")
    def detection_status(_admin=Depends(get_current_admin)):
        return {"enabled": detection_enabled(), "ffmpeg_available": bool(ffmpeg_exe()),
                **MANAGER.status()}
