"""Profilo e onboarding prima registrazione: catalogo avatar, nome, legacy.

- Nuovo registrato: profile_setup_completed=False finché non sceglie nome/icona.
- Utente esistente (campo assente): mai bloccato, flag esposto come True.
- profileImage accetta solo id del catalogo (niente URL liberi).
"""
import os

import pytest

from conftest import unique_email
from services import profile as profile_rules


# ---------- Logica pura ----------

def test_catalogo_avatar_completo_e_file_presenti():
    assert len(profile_rules.AVATAR_IDS) >= 44  # 8 classici + almeno 36 nuovi
    assert len(set(profile_rules.AVATAR_IDS)) == len(profile_rules.AVATAR_IDS)
    public = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "public", "avatars")
    for avatar_id in profile_rules.NEW_AVATAR_IDS:
        assert os.path.isfile(os.path.join(public, f"{avatar_id}.svg")), avatar_id
    for avatar_id in profile_rules.LEGACY_AVATAR_IDS:
        assert os.path.isfile(os.path.join(public, f"{avatar_id}.webp")), avatar_id


def test_validazione_avatar():
    assert profile_rules.normalize_avatar("drago") == "drago"
    assert profile_rules.normalize_avatar("red") == "red"  # storico
    assert profile_rules.normalize_avatar(None) is None
    assert profile_rules.normalize_avatar("  ") is None
    for bad in ("https://evil.example/x.png", "/avatars/drago.svg", "../secret", "DRAGO", 42):
        with pytest.raises(ValueError):
            profile_rules.normalize_avatar(bad)


def test_nome_profilo_normalizzato():
    assert profile_rules.normalize_profile_name("  <b>Anna</b>   Maria ") == "Anna Maria"
    assert profile_rules.normalize_profile_name("") == ""
    assert profile_rules.normalize_profile_name("", "anna") == "anna"
    assert len(profile_rules.normalize_profile_name("x" * 80)) == profile_rules.PROFILE_NAME_MAX


def test_legacy_senza_campo_non_bloccati():
    assert profile_rules.profile_setup_completed({}) is True
    assert profile_rules.profile_setup_completed({"profile_setup_completed": None}) is True
    assert profile_rules.profile_setup_completed({"profile_setup_completed": False}) is False
    assert profile_rules.profile_setup_completed({"profile_setup_completed": True}) is True


# ---------- API ----------

def test_registrazione_richiede_onboarding_e_salvataggio(api, core):
    email = unique_email("onboarding")
    r = api.post("/api/auth/register", json={"email": email, "password": "segreta1", "name": "Anna"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"]["profile_setup_completed"] is False
    assert body["user"]["profileImage"] is None
    token = body["token"]

    me = api.get("/api/auth/me", token=token)
    assert me.json()["profile_setup_completed"] is False

    # Scelta nome + icona dall'onboarding.
    r = api.request("PUT", "/api/auth/profile", token=token, json={
        "name": "  Anna  <i>Film</i> ", "profileImage": "unicorno", "profile_setup_completed": True,
    })
    assert r.status_code == 200, r.text
    saved = r.json()
    assert saved["name"] == "Anna Film"
    assert saved["profileImage"] == "unicorno"
    assert saved["profile_setup_completed"] is True
    assert "password" not in saved

    stored = core.users.find_one({"email": email})
    assert stored["profileImage"] == "unicorno"
    assert stored["profile_setup_completed"] is True
    assert stored["profile_setup_completed_at"]

    # Login successivo: niente più onboarding.
    r = api.post("/api/auth/login", json={"email": email, "password": "segreta1"})
    assert r.json()["user"]["profile_setup_completed"] is True
    assert r.json()["user"]["profileImage"] == "unicorno"
    core.users.delete_one({"email": email})


def test_utente_esistente_senza_campo_non_bloccato(api, make_user):
    _user, token = make_user()  # documento legacy: nessun campo onboarding
    me = api.get("/api/auth/me", token=token)
    assert me.status_code == 200
    assert me.json()["profile_setup_completed"] is True


def test_avatar_fuori_catalogo_rifiutato(api, make_user, core):
    user, token = make_user(profileImage="red")
    r = api.request("PUT", "/api/auth/profile", token=token,
                    json={"profileImage": "https://evil.example/avatar.png"})
    assert r.status_code == 400
    assert core.users.find_one({"id": user["id"]})["profileImage"] == "red"

    # Nome vuoto rifiutato; cambio solo icona (classica) consentito.
    assert api.request("PUT", "/api/auth/profile", token=token, json={"name": "   "}).status_code == 400
    r = api.request("PUT", "/api/auth/profile", token=token, json={"profileImage": "razzo"})
    assert r.status_code == 200 and r.json()["profileImage"] == "razzo"
