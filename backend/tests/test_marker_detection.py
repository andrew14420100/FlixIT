"""Test del rilevamento automatico marker con fingerprint sintetici.

Nessuna rete: le feature sono vettori casuali normalizzati con un segmento
identico incorporato a offset diversi (sigla/crediti), come accade tra
episodi della stessa serie.
"""
import threading
import time
from datetime import datetime, timezone

import numpy as np
import pytest

from services import marker_detection as md

DIM = 64
HEAD_FRAMES = int(md.HEAD_SECONDS / md.FRAME_HOP)   # 960
TAIL_FRAMES = int(md.TAIL_SECONDS / md.FRAME_HOP)   # 480


def _random_features(rng, frames):
    feats = rng.normal(size=(frames, DIM)).astype(np.float32)
    return feats / np.linalg.norm(feats, axis=1, keepdims=True)


def _embed(feats, segment, start_frame):
    out = feats.copy()
    out[start_frame:start_frame + len(segment)] = segment
    return out


@pytest.fixture(scope="module")
def intro_segment():
    return _random_features(np.random.default_rng(7), 120)  # 60 s


@pytest.fixture(scope="module")
def credits_segment():
    return _random_features(np.random.default_rng(11), 80)  # 40 s


def _episode_features(seed, intro_segment, intro_start_frame,
                      credits_segment, credits_start_frame,
                      duration=2700.0):
    rng = np.random.default_rng(seed)
    head = _embed(_random_features(rng, HEAD_FRAMES), intro_segment, intro_start_frame)
    tail = _embed(_random_features(rng, TAIL_FRAMES), credits_segment, credits_start_frame)
    return md.EpisodeFeatures(
        head=head, head_energy_db=np.zeros(HEAD_FRAMES, dtype=np.float32),
        tail=tail, tail_energy_db=np.zeros(TAIL_FRAMES, dtype=np.float32),
        duration=duration, tail_offset=duration - md.TAIL_SECONDS)


# ---------------------------------------------------------------- algoritmo

def test_intro_segmento_ripetuto(intro_segment):
    rng = np.random.default_rng(1)
    target = _embed(_random_features(rng, HEAD_FRAMES), intro_segment, 90)   # 45-105 s
    ref1 = _embed(_random_features(rng, HEAD_FRAMES), intro_segment, 20)     # 10-70 s
    ref2 = _embed(_random_features(rng, HEAD_FRAMES), intro_segment, 140)    # 70-130 s
    found = md.detect_intro(target, [ref1, ref2])
    assert found is not None
    assert abs(found["start"] - 45.0) <= 1.0
    assert abs(found["end"] - 105.0) <= 1.0
    assert found["refs"] == 2
    assert found["confidence"] >= 0.85


def test_nessun_match(intro_segment):
    rng = np.random.default_rng(2)
    target = _embed(_random_features(rng, HEAD_FRAMES), intro_segment, 90)
    refs = [_random_features(rng, HEAD_FRAMES) for _ in range(3)]
    assert md.detect_intro(target, refs) is None


def test_intro_troppo_corta_ignorata():
    rng = np.random.default_rng(3)
    short = _random_features(rng, 20)  # 10 s: sotto la soglia minima
    target = _embed(_random_features(rng, HEAD_FRAMES), short, 90)
    ref = _embed(_random_features(rng, HEAD_FRAMES), short, 20)
    assert md.detect_intro(target, [ref]) is None


def test_crediti_segmento_in_coda(intro_segment, credits_segment):
    # Crediti: ultimi 40 s circa, finiscono a 2 s dalla fine file.
    target = _episode_features(4, intro_segment, 90, credits_segment, 396)
    ref = _episode_features(5, intro_segment, 20, credits_segment, 392,
                            duration=2600.0)
    found = md.detect_credits(target, [ref])
    assert found is not None
    expected = target.tail_offset + 396 * md.FRAME_HOP  # 2658 s
    assert abs(found["credits_start"] - expected) <= 1.0
    assert found["confidence"] >= 0.8


def test_crediti_non_a_fine_file_ignorati(intro_segment, credits_segment):
    # Segmento ripetuto a metà coda (es. stessa scena): non sono i crediti.
    target = _episode_features(6, intro_segment, 90, credits_segment, 100)
    ref = _episode_features(7, intro_segment, 20, credits_segment, 120)
    assert md.detect_credits(target, [ref]) is None


def test_fingerprint_da_pcm_segmento_condiviso():
    """Audio sintetico: sequenze tonali diverse con 40 s identici condivisi."""
    rng = np.random.default_rng(8)
    sr = md.SAMPLE_RATE

    def tonal(seconds, seed):
        local = np.random.default_rng(seed)
        out = np.empty(int(seconds * sr), dtype=np.float32)
        step = sr // 2
        for i in range(0, len(out), step):
            freq = local.uniform(150, 1600)
            t = np.arange(min(step, len(out) - i)) / sr
            out[i:i + len(t)] = 0.4 * np.sin(2 * np.pi * freq * t) \
                + 0.2 * np.sin(2 * np.pi * freq * 2.01 * t)
        return out

    shared = tonal(40, 99)
    ep_a = np.concatenate([tonal(30, 1), shared, tonal(60, 2)])
    ep_b = np.concatenate([tonal(10, 3), shared, tonal(80, 4)])
    feats_a, energy_a = md.features_from_pcm((ep_a * 32767).astype(np.int16))
    feats_b, energy_b = md.features_from_pcm((ep_b * 32767).astype(np.int16))
    found = md.detect_intro(feats_a, [feats_b], energy_a, [energy_b])
    assert found is not None
    assert abs(found["start"] - 30.0) <= 2.0
    assert abs(found["end"] - 70.0) <= 2.0
    _ = rng


# ---------------------------------------------------------------- playlist

MASTER = """#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
1080p/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=426x240
240p/playlist.m3u8
"""

MEDIA = """#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg1.ts
#EXTINF:6.0,
seg2.ts
#EXT-X-ENDLIST
"""


def test_parse_playlist_variante_leggera():
    variants, audio = md.parse_master_playlist(
        MASTER, "https://vz-123.b-cdn.net/guid/playlist.m3u8")
    assert audio == []
    lightest = min(variants, key=lambda v: v["bandwidth"])
    assert lightest["url"] == "https://vz-123.b-cdn.net/guid/240p/playlist.m3u8"
    media = md.parse_media_playlist(MEDIA, lightest["url"])
    assert media["duration"] == 12.0 and media["ended"]
    assert media["segments"][0][1].endswith("/240p/seg1.ts")


def test_validazione_url_anti_ssrf():
    md._validate_https_url("https://vz-123.b-cdn.net/guid/playlist.m3u8", "vz-123.b-cdn.net")
    for bad in ("http://vz-123.b-cdn.net/x.m3u8",
                "https://localhost/x.m3u8",
                "https://127.0.0.1/x.m3u8",
                "https://192.168.1.10/x.m3u8",
                "https://user:pass@vz-123.b-cdn.net/x.m3u8"):
        with pytest.raises(ValueError):
            md._validate_https_url(bad)
    with pytest.raises(ValueError):  # segmento su altro host
        md._validate_https_url("https://evil.example.com/seg.ts", "vz-123.b-cdn.net")


# ---------------------------------------------------------------- fake DB

class FakeCursor(list):
    def limit(self, _n):
        return self


def _matches(doc, query):
    for key, expected in query.items():
        value = doc.get(key)
        if isinstance(expected, dict):
            if "$type" in expected and not isinstance(value, str):
                return False
            if "$ne" in expected and value == expected["$ne"]:
                return False
            if "$nin" in expected and value in expected["$nin"]:
                return False
            if "$exists" in expected and (key in doc) != expected["$exists"]:
                return False
        elif value != expected:
            return False
    return True


class FakeCollection:
    def __init__(self):
        self.docs = []

    def create_index(self, *args, **kwargs):
        pass

    def find_one(self, query):
        return next((dict(d) for d in self.docs if _matches(d, query)), None)

    def find(self, query, _fields=None):
        return FakeCursor([dict(d) for d in self.docs if _matches(d, query)])

    def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(update.get("$set", {}))
                return
        if upsert:
            doc = {k: v for k, v in query.items() if not isinstance(v, dict)}
            doc.update(update.get("$set", {}))
            self.docs.append(doc)


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


def _db_with_series(episodes=(1, 2, 3)):
    db = FakeDb()
    for episode in episodes:
        db["torrent_sources"].docs.append({
            "media_type": "tv", "tmdb_id": 10, "season": 1, "episode": episode,
            "hls_url": f"https://vz-123.b-cdn.net/ep{episode}/playlist.m3u8",
            "enabled": True, "quality": "1080p"})
    return db


def _provider(intro_segment, credits_segment, calls=None):
    starts = {1: (20, 392), 2: (90, 396), 3: (140, 390)}

    def provide(source):
        if calls is not None:
            calls.append(source["episode"])
        intro_start, credits_start = starts[source["episode"]]
        return _episode_features(100 + source["episode"], intro_segment,
                                 intro_start, credits_segment, credits_start)
    return provide


def test_detect_episode_riempie_e_deriva_recap(intro_segment, credits_segment):
    db = _db_with_series()
    calls = []
    res = md.detect_episode(db, 10, 1, 2,
                            feature_provider=_provider(intro_segment, credits_segment, calls))
    assert res["status"] == "detected"
    doc = db["episode_markers"].docs[0]
    assert abs(doc["intro"]["start"] - 45.0) <= 1.0
    assert abs(doc["credits_start"] - 2658.0) <= 1.0
    assert doc["recap"] == {"start": 0.0, "end": doc["intro"]["start"]}
    assert doc["sources"]["intro"]["source"] == "auto"
    assert doc["sources"]["intro"]["confidence"] >= 0.85
    assert doc["sources"]["recap"]["confidence"] == 0.55

    # Secondo giro: tutto presente, nessun download.
    calls.clear()
    res = md.detect_episode(db, 10, 1, 2,
                            feature_provider=_provider(intro_segment, credits_segment, calls))
    assert res["status"] == "skipped"
    assert calls == []


def test_detect_non_sovrascrive_manuale(intro_segment, credits_segment):
    db = _db_with_series()
    db["episode_markers"].docs.append({
        "tmdb_id": 10, "season": 1, "episode": 2,
        "intro": {"start": 40.0, "end": 100.0}, "recap": None, "credits_start": None,
        "sources": {"intro": {"source": "manual", "confidence": None, "detected_at": None},
                    "recap": {"source": "manual", "confidence": None, "detected_at": None}}})
    res = md.detect_episode(db, 10, 1, 2,
                            feature_provider=_provider(intro_segment, credits_segment))
    assert res["status"] == "detected"  # solo i crediti
    doc = db["episode_markers"].docs[0]
    assert doc["intro"] == {"start": 40.0, "end": 100.0}   # manuale intatto
    assert doc["recap"] is None                            # cancellato a mano: resta
    assert doc["credits_start"] is not None
    assert doc["sources"]["credits_start"]["source"] == "auto"


def test_tombstone_manuale_solo_force_riempie(intro_segment, credits_segment):
    db = _db_with_series()
    db["episode_markers"].docs.append({
        "tmdb_id": 10, "season": 1, "episode": 2,
        "intro": None, "recap": None, "credits_start": None,
        "sources": {f: {"source": "manual", "confidence": None, "detected_at": None}
                    for f in md.MARKER_FIELDS}})
    calls = []
    provider = _provider(intro_segment, credits_segment, calls)
    assert md.detect_episode(db, 10, 1, 2, feature_provider=provider)["status"] == "skipped"
    assert calls == []
    # Da Studio (force) si ripopola, senza toccare valori manuali presenti.
    assert md.detect_episode(db, 10, 1, 2, force=True,
                             feature_provider=provider)["status"] == "detected"
    assert db["episode_markers"].docs[0]["intro"] is not None


def test_detect_sorgenti_insufficienti(intro_segment, credits_segment):
    db = _db_with_series(episodes=(2,))
    res = md.detect_episode(db, 10, 1, 2,
                            feature_provider=_provider(intro_segment, credits_segment))
    assert res["status"] == "insufficient_sources"


# ---------------------------------------------------------------- trigger/coda

def test_maybe_trigger_dedup_throttle(monkeypatch):
    db = _db_with_series()
    enqueued = []
    monkeypatch.setattr(md.MANAGER, "enqueue",
                        lambda key, fn, **kw: enqueued.append(key) or "queued")
    assert md.maybe_trigger_episode(db, None, 10, 1, 2) == "queued"
    assert enqueued == ["episode:10:1:2"]
    # Marker completi: nessun trigger.
    doc = {"intro": {"start": 45, "end": 105}, "credits_start": 2658,
           "recap": {"start": 0, "end": 45}}
    assert md.maybe_trigger_episode(db, doc, 10, 1, 2) == "complete"
    # Tentativo recente senza esito: throttle.
    doc = {"auto_attempted_at": datetime.now(timezone.utc)}
    assert md.maybe_trigger_episode(db, doc, 10, 1, 2) == "throttled"
    # Episodio senza sorgente / serie con un solo episodio.
    assert md.maybe_trigger_episode(db, None, 10, 1, 9) == "insufficient_sources"
    assert md.maybe_trigger_episode(_db_with_series((2,)), None, 10, 1, 2) \
        == "insufficient_sources"
    assert len(enqueued) == 1


def test_rotte_admin_detect_e_permessi(monkeypatch):
    from fastapi import APIRouter, FastAPI
    from fastapi.testclient import TestClient

    from services.admin_permissions import required_permission

    # Stesso permesso catalogo delle altre rotte Studio/marker.
    assert required_permission("/api/admin/tv/10/season/1/markers/detect", "POST") == "catalog_edit"
    assert required_permission("/api/admin/tv/10/markers/detect-all", "POST") == "catalog_edit"
    assert required_permission("/api/admin/studio/markers/detect-all", "POST") == "catalog_edit"
    assert required_permission("/api/admin/studio/markers/detect/status", "GET") == "catalog_view"

    db = _db_with_series()
    enqueued = []
    monkeypatch.setattr(md.MANAGER, "enqueue",
                        lambda key, fn, **kw: enqueued.append(key) or "queued")
    app = FastAPI()
    router = APIRouter()
    md.register_marker_detection(router, db, lambda: {"email": "admin@example.com"})
    app.include_router(router)
    http = TestClient(app)
    res = http.post("/api/admin/tv/10/season/1/markers/detect")
    assert res.status_code == 200
    assert res.json() == {"status": "queued", "scope": "season", "tmdb_id": 10,
                          "season": 1, "episodes": 3}
    assert http.post("/api/admin/tv/10/markers/detect-all").json()["scope"] == "series"
    assert http.post("/api/admin/studio/markers/detect-all",
                     json={"limit_series": 5}).json()["limit_series"] == 5
    assert enqueued == ["season:10:1", "series:10", "catalog"]
    status = http.get("/api/admin/studio/markers/detect/status").json()
    assert status["enabled"] is True and "ffmpeg_available" in status
    # Serie senza sorgenti: conflitto chiaro, niente job.
    assert http.post("/api/admin/tv/999/season/1/markers/detect").status_code == 409


def test_manager_dedup_e_throttle():
    manager = md.DetectionManager()
    release = threading.Event()
    assert manager.enqueue("k", lambda: release.wait(5)) == "queued"
    assert manager.enqueue("k", lambda: None) == "already_queued"
    release.set()
    deadline = time.time() + 5
    while time.time() < deadline and manager.status()["active"]:
        time.sleep(0.02)
    assert manager.status()["active"] == []
    assert manager.enqueue("k", lambda: None) == "throttled"
    assert manager.enqueue("k", lambda: None, force=True) == "queued"
