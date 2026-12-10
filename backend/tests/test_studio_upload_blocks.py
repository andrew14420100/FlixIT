"""Regression tests for Studio uploads, using synthetic data and temporary storage."""
from types import SimpleNamespace
import shutil

from fastapi import FastAPI
from fastapi.testclient import TestClient

import studio_dashboard as studio


def setup_studio(tmp_path, monkeypatch, role="superadmin"):
    for name, folder in (("BASE", tmp_path), ("INBOX", tmp_path / "inbox"),
                         ("MEDIA", tmp_path / "media"), ("JOBS", tmp_path / "jobs")):
        monkeypatch.setattr(studio, name, folder)

    async def identify(core, filename):
        return "movie/123", "Film [tmdb-123].mp4", "Synthetic test"

    async def get_current_admin():
        return {"role": role}

    async def get_current_user():
        return {"id": "test"}

    monkeypatch.setattr(studio, "identify", identify)
    monkeypatch.setattr(studio.shutil, "disk_usage",
                        lambda path: shutil._ntuple_diskusage(10**12, 0, 10**12))
    app = FastAPI()
    studio.install_studio_dashboard(app, SimpleNamespace(
        get_current_admin=get_current_admin, get_current_user=get_current_user))
    return TestClient(app)


def test_larger_chunks_and_resume(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    prefix = "/api/admin/studio/v1"
    size = 5 * 1024**2 + 19
    started = client.post(prefix + "/start", json={"filename": "test.mp4",
                          "size": size, "authorized": True})
    assert started.status_code == 200
    job = started.json()
    assert job["chunk"] == 16 * 1024**2
    path = prefix + "/jobs/" + job["id"]
    data = b"a" * (5 * 1024**2)
    assert client.put(path + "/chunk?at=0", content=data).json()["offset"] == len(data)
    resumed = client.get(path).json()
    assert resumed["offset"] == len(data)
    assert resumed["chunk"] == job["chunk"]
    assert client.put(path + "/chunk?at=0", content=b"a").status_code == 409
    assert client.put(path + "/chunk?at=" + str(len(data)), content=b"b" * 19).status_code == 200
    finished = client.post(path + "/finish")
    assert finished.status_code == 200
    # Trasferimento completato non vuol dire video pronto: senza importatore attivo resta in coda, dichiarandolo.
    assert finished.json()["state"] == "queued"
    assert finished.json()["blocked"] is True
    assert (studio.INBOX / job["canonical"]).read_bytes() == data + b"b" * 19


def test_reject_oversized_chunk(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    prefix = "/api/admin/studio/v1"
    job = client.post(prefix + "/start", json={"filename": "test.mp4",
                      "size": studio.CHUNK + 1, "authorized": True}).json()
    path = prefix + "/jobs/" + job["id"]
    assert client.put(path + "/chunk?at=0", content=b"x" * (studio.CHUNK + 1)).status_code == 413
    assert client.get(path).json()["offset"] == 0


def test_rights_and_permissions_still_required(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    prefix = "/api/admin/studio/v1"
    assert client.post(prefix + "/start", json={"filename": "test.mp4", "size": 20,
                                               "authorized": False}).status_code == 400
    client = setup_studio(tmp_path, monkeypatch, role="editor")
    assert client.get(prefix + "/jobs").status_code == 403
    assert client.post(prefix + "/start", json={"filename": "test.mp4", "size": 20,
                                               "authorized": True}).status_code == 403


def test_ripresa_senza_dati_del_browser(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    prefix = "/api/admin/studio/v1"
    body = {"filename": "test.mp4", "size": 100, "authorized": True}
    first = client.post(prefix + "/start", json=body).json()
    client.put(prefix + "/jobs/" + first["id"] + "/chunk?at=0", content=b"x" * 40)
    again = client.post(prefix + "/start", json=body)
    assert again.status_code == 200
    assert again.json()["id"] == first["id"] and again.json()["offset"] == 40 and again.json()["resumed"]
    other = client.post(prefix + "/start", json={**body, "size": 101})
    assert other.status_code == 409  # stesso titolo ma file diverso: niente sovrapposizioni


def finished_job(client):
    prefix = "/api/admin/studio/v1"
    job = client.post(prefix + "/start", json={"filename": "test.mp4", "size": 10, "authorized": True}).json()
    path = prefix + "/jobs/" + job["id"]
    client.put(path + "/chunk?at=0", content=b"z" * 10)
    client.post(path + "/finish")
    return job, path


def test_stati_dell_elaborazione(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    job, path = finished_job(client)
    (studio.JOBS / ".importer-heartbeat").write_text("1")
    state = client.get(path).json()
    assert state["state"] == "queued" and not state.get("blocked")
    outcome = studio.outcome_file("movie/123")
    outcome.parent.mkdir(parents=True, exist_ok=True)
    outcome.write_text('{"state": "analyzing"}')
    assert client.get(path).json()["state"] == "analyzing"
    outcome.write_text('{"state": "failed", "reason": "Codec video non compatibile"}')
    failed = client.get(path).json()
    assert failed["state"] == "failed" and "Codec" in failed["reason"]
    # Un elaborazione fallita si può annullare: il file esce dalla coda dell'importatore.
    assert client.delete(path).status_code == 200
    assert not (studio.INBOX / job["canonical"]).exists()


def test_caricamento_fermo_risulta_interrotto(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    prefix = "/api/admin/studio/v1"
    job = client.post(prefix + "/start", json={"filename": "test.mp4", "size": 100, "authorized": True}).json()
    client.put(prefix + "/jobs/" + job["id"] + "/chunk?at=0", content=b"x" * 10)
    monkeypatch.setattr(studio, "UPLOAD_IDLE", -1)
    assert client.get(prefix + "/jobs/" + job["id"]).json()["state"] == "interrupted"


def test_elenco_dichiara_spazio_effimero(tmp_path, monkeypatch):
    client = setup_studio(tmp_path, monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.delenv("STUDIO_DATA_DIR", raising=False)
    data = client.get("/api/admin/studio/v1/jobs").json()
    assert data["persistent"] is False and data["importer"] is False


def test_niente_caricamenti_su_spazio_effimero(tmp_path, monkeypatch):
    """Su Render senza disco persistente un video caricato si perderebbe al primo riavvio: il caricamento è rifiutato."""
    client = setup_studio(tmp_path, monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.delenv("STUDIO_DATA_DIR", raising=False)
    monkeypatch.delenv("STUDIO_ALLOW_EPHEMERAL", raising=False)
    r = client.post("/api/admin/studio/v1/start", json={"filename": "test.mp4", "size": 10, "authorized": True})
    assert r.status_code == 409 and "permanente" in r.json()["detail"]
    assert not list(studio.JOBS.glob("*.json"))
