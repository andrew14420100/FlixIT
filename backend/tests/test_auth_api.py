"""Autenticazione: registrazione, accesso, sessione e rifiuto dei token non validi."""
from datetime import datetime, timedelta, timezone

import jwt

from conftest import unique_email


def test_registrazione_accesso_e_profilo(api, core):
    email = unique_email("reg")
    r = api.post("/api/auth/register", json={"email": email.upper(), "password": "segreta1", "name": "<b>Anna</b>"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["token"]
    assert body["user"]["email"] == email  # salvata in minuscolo
    assert body["user"]["name"] == "Anna"  # niente HTML nel nome
    assert "password" not in body["user"]

    stored = core.users.find_one({"email": email})
    assert stored["role"] == "user"
    assert stored["password"].startswith("$2") and "segreta1" not in stored["password"]

    r = api.post("/api/auth/login", json={"email": email, "password": "segreta1"})
    assert r.status_code == 200
    me = api.get("/api/auth/me", token=r.json()["token"])
    assert me.status_code == 200
    assert me.json()["email"] == email
    assert "password" not in me.json()
    core.users.delete_one({"email": email})


def test_registrazione_rifiuta_dati_non_validi(api, make_user):
    user, _ = make_user()
    assert api.post("/api/auth/register", json={"email": user["email"], "password": "segreta1"}).status_code == 400
    assert api.post("/api/auth/register", json={"email": unique_email(), "password": "123"}).status_code == 400
    assert api.post("/api/auth/register", json={"email": "non-una-email", "password": "segreta1"}).status_code == 400


def test_accesso_con_credenziali_sbagliate(api, make_user):
    user, _ = make_user(password="giusta-123")
    assert api.post("/api/auth/login", json={"email": user["email"], "password": "sbagliata"}).status_code == 401
    assert api.post("/api/auth/login", json={"email": unique_email("nessuno"), "password": "x"}).status_code == 401
    assert api.post("/api/auth/login", json={"email": user["email"], "password": "giusta-123"}).status_code == 200


def test_token_non_validi_vengono_rifiutati(api, core, make_user):
    user, _ = make_user()
    now = datetime.now(timezone.utc)
    forged = jwt.encode({"user_id": user["id"], "exp": now + timedelta(hours=1), "iat": now}, "chiave-sbagliata", algorithm="HS256")
    expired = jwt.encode({"user_id": user["id"], "exp": now - timedelta(minutes=1), "iat": now - timedelta(hours=2)}, core.JWT_SECRET, algorithm="HS256")
    ghost = jwt.encode({"user_id": "utente-inesistente", "exp": now + timedelta(hours=1), "iat": now}, core.JWT_SECRET, algorithm="HS256")

    assert api.get("/api/auth/me", token=forged).status_code == 401
    assert api.get("/api/auth/me", token=expired).status_code == 401
    assert api.get("/api/auth/me", token=ghost).status_code == 401
    assert api.get("/api/auth/me").status_code in (401, 403)


def test_cambio_password_invalida_le_sessioni_precedenti(api, core, make_user):
    user, token = make_user()
    assert api.get("/api/auth/me", token=token).status_code == 200
    later = (datetime.now(timezone.utc) + timedelta(seconds=30)).isoformat()
    core.users.update_one({"id": user["id"]}, {"$set": {"password_changed_at": later}})
    assert api.get("/api/auth/me", token=token).status_code == 401


def test_utente_sospeso_non_accede(api, make_user):
    user, token = make_user(password="giusta-123", banned=True, ban_reason="test")
    assert api.post("/api/auth/login", json={"email": user["email"], "password": "giusta-123"}).status_code == 403
    assert api.get("/api/auth/me", token=token).status_code == 403
