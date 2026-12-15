import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from services import marker_detection
from services.episode_markers import EpisodeMarkers, public_markers, register_episode_markers


def test_markers_validi():
    data = EpisodeMarkers(recap={"start": 0, "end": 45}, intro={"start": 45, "end": 105},
                          credits_start=2540.5)
    assert data.intro.end == 105
    assert data.credits_start == 2540.5
    out = public_markers({"intro": {"start": 10, "end": 70}})
    assert out["intro"] == {"start": 10.0, "end": 70.0}
    assert out["recap"] is None
    assert out["credits_start"] is None
    # Documento vecchio senza provenienza: valore presente = impostato a mano.
    assert out["sources"]["intro"]["source"] == "manual"
    assert public_markers(None)["intro"] is None
    assert public_markers(None)["credits_start"] is None


def test_markers_invalidi():
    with pytest.raises(ValidationError):
        EpisodeMarkers(intro={"start": 90, "end": 30})
    with pytest.raises(ValidationError):
        EpisodeMarkers(recap={"start": 0, "end": 5000})
    with pytest.raises(ValidationError):
        EpisodeMarkers(credits_start=0)
    with pytest.raises(ValidationError):
        EpisodeMarkers(intro={"start": 45, "end": 105}, credits_start=60)
    # Dati vecchi/corrotti non devono rompere il player.
    assert public_markers({"intro": {"start": "x"}, "credits_start": "x"})["intro"] is None
    assert public_markers({"credits_start": -5})["credits_start"] is None


def test_public_markers_provenienza_auto():
    out = public_markers({
        "intro": {"start": 45, "end": 105}, "credits_start": 2540,
        "sources": {"intro": {"source": "auto", "confidence": 0.93,
                              "detected_at": "2026-12-15T18:00:00+00:00"},
                    "credits_start": {"source": "auto", "confidence": 0.9,
                                      "detected_at": "2026-12-15T18:00:00+00:00"}}})
    assert out["credits_start"] == 2540.0
    assert out["sources"]["intro"] == {"source": "auto", "confidence": 0.93,
                                       "detected_at": "2026-12-15T18:00:00+00:00"}
    assert out["sources"]["recap"] is None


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

    def delete_one(self, query):
        self.docs = [d for d in self.docs if not _matches(d, query)]


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


@pytest.fixture()
def client(monkeypatch):
    db = FakeDb()
    triggers = []
    monkeypatch.setattr(marker_detection, "maybe_trigger_episode",
                        lambda *args: triggers.append(args) or "queued")
    app = FastAPI()
    router = APIRouter()
    register_episode_markers(router, db, lambda: {"email": "admin@example.com"})
    app.include_router(router)
    return TestClient(app), db, triggers


def test_put_preserva_crediti_e_null_manuale(client):
    http, db, _ = client
    res = http.put("/api/admin/tv/10/1/2/markers", json={
        "intro": {"start": 45, "end": 105}, "recap": {"start": 0, "end": 45},
        "credits_start": 2540})
    assert res.status_code == 200
    assert res.json()["credits_start"] == 2540.0
    assert res.json()["sources"]["intro"]["source"] == "manual"

    # Client vecchio senza credits_start: i crediti restano.
    res = http.put("/api/admin/tv/10/1/2/markers", json={
        "intro": {"start": 50, "end": 110}, "recap": None})
    assert res.json()["credits_start"] == 2540.0
    assert res.json()["recap"] is None
    assert res.json()["sources"]["recap"]["source"] == "manual"

    # Null esplicito: cancellazione manuale dei crediti.
    res = http.put("/api/admin/tv/10/1/2/markers", json={"credits_start": None})
    assert res.json()["credits_start"] is None
    assert res.json()["intro"] == {"start": 50.0, "end": 110.0}
    assert db["episode_markers"].docs[0]["sources"]["credits_start"]["source"] == "manual"


def test_delete_tombstone_e_get_trigger(client):
    http, db, triggers = client
    http.put("/api/admin/tv/10/1/2/markers", json={"intro": {"start": 45, "end": 105}})
    res = http.delete("/api/admin/tv/10/1/2/markers")
    assert res.json()["intro"] is None
    assert res.json()["credits_start"] is None
    # Il documento resta come tombstone manuale: l'automatico non ricrea subito.
    assert db["episode_markers"].docs[0]["sources"]["intro"]["source"] == "manual"

    res = http.get("/api/public/tv/10/1/2/markers")
    assert res.status_code == 200
    assert res.json()["intro"] is None
    assert len(triggers) == 1
