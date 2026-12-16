"""«Richiedi un titolo»: creazione, duplicati, sostegni, limiti, admin, notifiche.

Fake DB in memoria (come test_episode_markers.py): niente MongoDB né rete.
"""
import re
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from services.account_erasure import erase_user_data
from services.admin_permissions import ALL_PERMISSIONS, required_permission
from services.title_requests import normalize_title, register_title_requests


def _matches(doc, query):
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches(doc, sub) for sub in expected):
                return False
            continue
        value = doc.get(key)
        if isinstance(expected, dict):
            if "$in" in expected and value not in expected["$in"]:
                return False
            if "$ne" in expected and value == expected["$ne"]:
                return False
            if "$gte" in expected and not (value is not None and value >= expected["$gte"]):
                return False
            if "$regex" in expected:
                flags = re.IGNORECASE if "i" in expected.get("$options", "") else 0
                if not re.search(expected["$regex"], str(value or ""), flags):
                    return False
        elif isinstance(value, list):
            if expected not in value:
                return False
        elif value != expected:
            return False
    return True


class FakeCursor(list):
    def sort(self, spec):
        for key, direction in reversed(spec):
            super().sort(key=lambda d: (d.get(key) is None, d.get(key)),
                         reverse=direction < 0)
        return self

    def skip(self, n):
        return FakeCursor(self[n:])

    def limit(self, n):
        return FakeCursor(self[:n])


class _Result:
    def __init__(self, count):
        self.deleted_count = count
        self.modified_count = count


class FakeCollection:
    def __init__(self):
        self.docs = []

    def create_index(self, *args, **kwargs):
        pass

    def insert_one(self, doc):
        self.docs.append(dict(doc))

    def find_one(self, query, _fields=None):
        return next((dict(d) for d in self.docs if _matches(d, query)), None)

    def find(self, query=None, _fields=None):
        return FakeCursor([dict(d) for d in self.docs if _matches(d, query or {})])

    def count_documents(self, query):
        return sum(1 for d in self.docs if _matches(d, query))

    def update_one(self, query, update):
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(update.get("$set", {}))
                return _Result(1)
        return _Result(0)

    def update_many(self, query, update):
        n = 0
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(update.get("$set", {}))
                n += 1
        return _Result(n)

    def delete_one(self, query):
        for i, doc in enumerate(self.docs):
            if _matches(doc, query):
                del self.docs[i]
                return _Result(1)
        return _Result(0)

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _matches(d, query)]
        return _Result(before - len(self.docs))


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


USERS = {
    "u1": {"id": "u1", "email": "uno@example.com", "name": "Uno", "role": "user"},
    "u2": {"id": "u2", "email": "due@example.com", "name": "Due", "role": "user"},
    "adm": {"id": "adm", "email": "admin@example.com", "name": "Admin", "role": "admin"},
    "sup": {"id": "sup", "email": "super@example.com", "name": "Super", "role": "superadmin"},
}


@pytest.fixture()
def env():
    db = FakeDb()
    logs = []

    def get_current_user(request: Request):
        user = USERS.get(request.headers.get("x-user", ""))
        if not user:
            raise HTTPException(status_code=401, detail="Non autenticato")
        return dict(user)

    def get_current_admin(request: Request):
        user = get_current_user(request)
        if user["role"] not in ("admin", "superadmin"):
            raise HTTPException(status_code=403, detail="Permessi insufficienti")
        return user

    core = SimpleNamespace(
        db=db, get_current_user=get_current_user, get_current_admin=get_current_admin,
        log_admin_action=lambda action, cid=None, meta=None: logs.append((action, cid, meta)))
    app = FastAPI()
    register_title_requests(app, core)  # notify=None: scrive in notifications
    return TestClient(app), db, logs


def H(user):
    return {"x-user": user}


def create(http, user="u1", **body):
    body.setdefault("title", "Dune - Parte due")
    return http.post("/api/title-requests", json=body, headers=H(user))


def seed(db, user_id="u1", title="Titolo", hours_ago=0, status="pending", **extra):
    ts = (datetime.now(timezone.utc) - timedelta(hours=hours_ago)).isoformat()
    doc = {"id": f"seed-{len(db['title_requests'].docs)}-{user_id}", "user_id": user_id,
           "user_email": f"{user_id}@example.com", "user_name": user_id, "title": title,
           "normalized_title": normalize_title(title), "year": None, "media_type": "movie",
           "tmdb_id": None, "poster_path": None, "note": "", "status": status,
           "admin_note": "", "public_note": "", "supporters": [], "support_count": 0,
           "dedupe_key": f"title:{normalize_title(title)}::movie",
           "created_at": ts, "updated_at": ts, **extra}
    db["title_requests"].insert_one(doc)
    return doc


def test_normalize_title():
    assert normalize_title("  L'Èra  Glaciale! ") == "era glaciale"
    assert normalize_title("The Matrix") == "matrix"
    assert normalize_title("Amélie") == "amelie"


def test_creazione_login_e_notifica_admin(env):
    http, db, _ = env
    assert http.post("/api/title-requests", json={"title": "Dune"}).status_code == 401
    assert http.get("/api/title-requests/mine").status_code == 401

    res = create(http, year=2024, media_type="movie", tmdb_id=693134,
                 poster_path="/abc.jpg", note="In 4K se possibile")
    assert res.status_code == 201, res.text
    item = res.json()
    assert item["status"] == "pending" and item["support_count"] == 0
    assert item["tmdbId"] == 693134 and item["posterPath"] == "/abc.jpg"
    assert item["note"] == "In 4K se possibile" and "admin_note" not in item

    notes = db["notifications"].docs
    assert len(notes) == 1 and notes[0]["recipient"] == "admin"
    assert notes[0]["type"] == "title_request_new"
    assert notes[0]["link"] == f"/admin/richieste-titoli?id={item['id']}"

    mine = http.get("/api/title-requests/mine", headers=H("u1")).json()
    assert mine["total"] == 1 and mine["counts"]["pending"] == 1
    assert http.get("/api/title-requests/mine", headers=H("u2")).json()["total"] == 0


def test_validazione(env):
    http, _, _ = env
    for body in ({"title": "   "}, {"title": "x" * 201}, {"title": "Dune", "year": 1800},
                 {"title": "Dune", "year": 2999}, {"title": "Dune", "media_type": "book"},
                 {"title": "Dune", "tmdb_id": 0}, {"title": "Dune", "note": "x" * 1001},
                 {"title": "Dune", "poster_path": "https://evil.example/x.jpg"},
                 {"title": "Dune", "poster_path": "javascript:alert(1)"}):
        assert create(http, **body).status_code == 422, body
    # Alias camelCase e tipo in italiano accettati.
    res = http.post("/api/title-requests", headers=H("u1"), json={
        "title": "Una serie", "mediaType": "serie", "tmdbId": 42, "posterPath": "/p.jpg"})
    assert res.status_code == 201 and res.json()["media_type"] == "tv"


def test_duplicati_stesso_utente(env):
    http, db, _ = env
    first = create(http, tmdb_id=693134, media_type="movie").json()
    dup = create(http, title="Altro nome", tmdb_id=693134, media_type="movie")
    assert dup.status_code == 409
    assert dup.json()["detail"]["id"] == first["id"]
    assert dup.json()["detail"]["code"] == "duplicate_title_request"

    create(http, title="L'Èra glaciale", year=2002)
    assert create(http, title="era glaciale", year=2002).status_code == 409
    # Anno diverso = remake diverso, consentito.
    assert create(http, title="Era glaciale", year=2022).status_code == 201

    # Richiesta chiusa (rifiutata): si può richiedere di nuovo.
    db["title_requests"].update_one({"id": first["id"]}, {"$set": {"status": "rejected"}})
    assert create(http, tmdb_id=693134, media_type="movie").status_code == 201


def test_elenco_pubblico_e_sostegno(env):
    http, db, _ = env
    item = create(http, note="nota privata", tmdb_id=1, media_type="movie").json()

    listing = http.get("/api/title-requests", headers=H("u2")).json()
    assert listing["total"] == 1
    shown = listing["items"][0]
    assert "note" not in shown and "user_email" not in shown and "user_id" not in shown
    assert shown["is_mine"] is False and shown["supported_by_me"] is False

    assert http.post(f"/api/title-requests/{item['id']}/support",
                     headers=H("u1")).status_code == 400  # propria richiesta
    res = http.post(f"/api/title-requests/{item['id']}/support", headers=H("u2"))
    assert res.status_code == 200 and res.json()["supported"] is True
    assert res.json()["support_count"] == 1
    res = http.post(f"/api/title-requests/{item['id']}/support", headers=H("u2"))
    assert res.json()["supported"] is False and res.json()["support_count"] == 0
    assert http.post("/api/title-requests/nope/support", headers=H("u2")).status_code == 404

    db["title_requests"].update_one({"id": item["id"]}, {"$set": {"status": "added"}})
    assert http.post(f"/api/title-requests/{item['id']}/support",
                     headers=H("u2")).status_code == 400
    # Le aggiunte non compaiono più nell'elenco da sostenere.
    assert http.get("/api/title-requests", headers=H("u2")).json()["total"] == 0


def test_elenco_pubblico_ospite_e_statistiche(env):
    http, db, _ = env
    item = create(http, note="nota privata", tmdb_id=1, media_type="movie").json()
    create(http, user="u2", title="Una serie", media_type="tv")
    http.post(f"/api/title-requests/{item['id']}/support", headers=H("u2"))
    seed(db, title="Già aggiunta", status="added", support_count=3,
         supporters=["a", "b", "c"])

    # Ospite (nessun header) e token non valido: lista visibile, vista ospite.
    for headers in ({}, {"x-user": "sconosciuto"}):
        res = http.get("/api/title-requests", headers=headers)
        assert res.status_code == 200, res.text
        listing = res.json()
        assert listing["total"] == 2  # solo aperte di default
        for shown in listing["items"]:
            assert "note" not in shown and "user_email" not in shown
            assert "user_id" not in shown and "supporters" not in shown
            assert shown["is_mine"] is False and shown["supported_by_me"] is False
        stats = listing["stats"]
        assert stats["open"] == 2 and stats["added"] == 1 and stats["total"] == 3
        assert stats["total_support"] == 4  # 1 sostegno + 3 sulla aggiunta
        assert stats["counts"]["pending"] == 2 and stats["counts"]["added"] == 1

    # Con login la stessa lista dice mia/sostenuta; filtro stato chiuse ok.
    mine_view = http.get("/api/title-requests", headers=H("u2")).json()["items"]
    dune = next(i for i in mine_view if i["id"] == item["id"])
    assert dune["supported_by_me"] is True and dune["is_mine"] is False
    added = http.get("/api/title-requests?status=added").json()
    assert added["total"] == 1 and added["items"][0]["title"] == "Già aggiunta"
    # Sostenere resta riservato agli account.
    assert http.post(f"/api/title-requests/{item['id']}/support").status_code == 401


def test_rate_limit(env):
    http, db, _ = env
    for i in range(5):
        seed(db, title=f"Recente {i}", hours_ago=0.1)
    res = create(http, title="Sesta")
    assert res.status_code == 429 and res.json()["detail"]["code"] == "rate_limited"

    db2_user = "u2"
    for i in range(20):
        seed(db, user_id=db2_user, title=f"Giorno {i}", hours_ago=2)
    assert create(http, user=db2_user, title="Ventunesima").status_code == 429

    # Admin esente dai limiti.
    for i in range(6):
        seed(db, user_id="adm", title=f"Admin {i}", hours_ago=0.1)
    assert create(http, user="adm", title="Admin ancora").status_code == 201


def test_admin_elenco_conteggi_e_aggregati(env):
    http, db, _ = env
    a = create(http, user="u1", title="Dune", tmdb_id=438631, media_type="movie").json()
    b = create(http, user="u2", title="Dune", tmdb_id=438631, media_type="movie").json()
    create(http, user="u2", title="Una serie", media_type="tv")
    http.post(f"/api/title-requests/{a['id']}/support", headers=H("u2"))

    assert http.get("/api/admin/title-requests", headers=H("u1")).status_code == 403
    res = http.get("/api/admin/title-requests", headers=H("adm")).json()
    assert res["total"] == 3 and res["counts"]["pending"] == 3 and res["open"] == 3
    dune = next(i for i in res["items"] if i["id"] == a["id"])
    assert dune["duplicate_count"] == 1 and dune["aggregate_requests"] == 2
    assert dune["aggregate_support"] == 1 and dune["user_email"] == "uno@example.com"
    assert next(i for i in res["items"] if i["id"] == b["id"])["duplicate_count"] == 1

    counts = http.get("/api/admin/title-requests/counts", headers=H("sup")).json()
    assert counts["total"] == 3 and counts["media_types"] == {"movie": 2, "tv": 1, "unknown": 0}

    found = http.get("/api/admin/title-requests?q=serie&media_type=tv",
                     headers=H("adm")).json()
    assert found["total"] == 1
    popular = http.get("/api/admin/title-requests?sort=popular", headers=H("adm")).json()
    assert popular["items"][0]["id"] == a["id"]
    assert http.get("/api/admin/title-requests?status=boh",
                    headers=H("adm")).status_code == 400


def test_admin_patch_notifiche_e_delete(env):
    http, db, logs = env
    item = create(http, user="u1", title="Dune").json()
    http.post(f"/api/title-requests/{item['id']}/support", headers=H("u2"))
    db["notifications"].docs.clear()

    res = http.patch(f"/api/admin/title-requests/{item['id']}", headers=H("adm"), json={
        "status": "added", "admin_note": "caricato da Bunny",
        "public_note": "Ora in catalogo in 4K"})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "added" and res.json()["admin_note"] == "caricato da Bunny"

    notes = db["notifications"].docs
    assert {n["user_id"] for n in notes} == {"u1", "u2"}  # richiedente + sostenitore
    assert all(n["recipient"] == "user" and n["link"] == "/richiedi-un-titolo"
               and n["type"] == "title_request_status" for n in notes)
    assert "Aggiunta al catalogo" in notes[0]["title"]
    assert notes[0]["body"] == "Ora in catalogo in 4K"
    assert logs and logs[-1][0] == "title_request_status"

    # La nota interna non arriva all'utente; quella pubblica sì.
    mine = http.get("/api/title-requests/mine", headers=H("u1")).json()["items"][0]
    assert "admin_note" not in mine and mine["public_note"] == "Ora in catalogo in 4K"

    # Stesso stato: nessuna nuova notifica.
    db["notifications"].docs.clear()
    http.patch(f"/api/admin/title-requests/{item['id']}", headers=H("adm"),
               json={"status": "added", "public_note": "Aggiornato"})
    assert db["notifications"].docs == []

    assert http.patch(f"/api/admin/title-requests/{item['id']}", headers=H("adm"),
                      json={}).status_code == 400
    assert http.patch(f"/api/admin/title-requests/{item['id']}", headers=H("adm"),
                      json={"status": "boh"}).status_code == 422
    assert http.patch("/api/admin/title-requests/nope", headers=H("adm"),
                      json={"status": "added"}).status_code == 404

    assert http.delete(f"/api/admin/title-requests/{item['id']}",
                       headers=H("adm")).json() == {"ok": True}
    assert http.get(f"/api/admin/title-requests/{item['id']}",
                    headers=H("adm")).status_code == 404
    assert http.delete(f"/api/admin/title-requests/{item['id']}",
                       headers=H("adm")).status_code == 404


def test_permessi_admin():
    assert required_permission("/api/admin/title-requests", "GET") == "title_requests_view"
    assert required_permission("/api/admin/title-requests/counts", "GET") == "title_requests_view"
    assert required_permission("/api/admin/title-requests/abc", "PATCH") == "title_requests_manage"
    assert required_permission("/api/admin/title-requests/abc", "DELETE") == "title_requests_manage"
    assert {"title_requests_view", "title_requests_manage"} <= set(ALL_PERMISSIONS)


def test_cancellazione_account(env):
    http, db, _ = env
    mine = create(http, user="u1", title="Mio titolo").json()
    other = create(http, user="u2", title="Altro titolo").json()
    http.post(f"/api/title-requests/{other['id']}/support", headers=H("u1"))

    removed = erase_user_data(db, "u1")
    assert removed["title_requests"] == 1 and removed["title_request_supports"] == 1
    assert db["title_requests"].find_one({"id": mine["id"]}) is None
    kept = db["title_requests"].find_one({"id": other["id"]})
    assert kept["supporters"] == [] and kept["support_count"] == 0
