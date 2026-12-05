"""Allegati dei ticket senza Object Storage Emergent (Render): MongoDB GridFS, tipo reale e dimensione verificati.

Prima: senza EMERGENT_LLM_KEY ogni caricamento rispondeva 502, il tipo era quello dichiarato dal
browser e il file veniva letto tutto in memoria prima del controllo della dimensione."""
import io

import pytest

from tests.conftest import requires_db

pytestmark = requires_db

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


@pytest.fixture(autouse=True)
def senza_emergent(monkeypatch):
    monkeypatch.delenv("EMERGENT_LLM_KEY", raising=False)


def upload(api, token, data, name="schermata.png", ctype="image/png"):
    return api.post("/api/tickets/upload", token=token, files={"file": (name, io.BytesIO(data), ctype)})


def test_caricamento_e_lettura_su_gridfs(api, make_user):
    _, token = make_user()
    r = upload(api, token, PNG)
    assert r.status_code == 200, r.text
    file_id = r.json()["id"]
    assert r.json()["content_type"] == "image/png"
    got = api.get(f"/api/files/{file_id}", token=token)
    assert got.status_code == 200
    assert got.content == PNG
    assert got.headers["x-content-type-options"] == "nosniff"


def test_tipo_riconosciuto_dai_byte_non_dal_nome(api, make_user):
    _, token = make_user()
    r = upload(api, token, JPEG, name="foto.png", ctype="image/png")
    assert r.status_code == 200 and r.json()["content_type"] == "image/jpeg"
    fake = upload(api, token, b"<html><script>alert(1)</script>", name="x.png", ctype="image/png")
    assert fake.status_code == 400


def test_file_troppo_grande(api, make_user):
    _, token = make_user()
    r = upload(api, token, PNG + b"\x00" * (5 * 1024 * 1024))
    assert r.status_code == 413


def test_un_altro_utente_non_legge_l_allegato(api, make_user):
    _, owner = make_user()
    _, other = make_user()
    file_id = upload(api, owner, PNG).json()["id"]
    assert api.get(f"/api/files/{file_id}", token=other).status_code == 403


def test_allegato_emergent_senza_chiave_e_un_errore_temporaneo(api, core, make_user):
    user, token = make_user()
    core.db["files"].insert_one({"id": "vecchio-emergent", "storage_path": "flixit/tickets/x/y.png", "owner_id": user["id"],
                                 "content_type": "image/png", "is_deleted": False})
    r = api.get("/api/files/vecchio-emergent", token=token)
    assert r.status_code == 503
