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
    assert finished.json()["state"] == "processing"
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
