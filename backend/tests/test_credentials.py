"""Credenziali: niente valori di riserva, niente chiavi nelle risposte o nei log, ponte TMDB protetto."""
import logging
import os
import re
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

BACKEND = Path(__file__).resolve().parents[1]


def _start(env_jwt):
    env = {k: v for k, v in os.environ.items() if k != "JWT_SECRET"}
    if env_jwt is not None:
        env["JWT_SECRET"] = env_jwt
    code = "import secrets_config as s; s.require_jwt_secret(); print('avviato')"
    return subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True)


@pytest.mark.parametrize("value", [None, "", "netflix-admin-super-secret-key-2024", "corta", "a" * 64, " " + "x" * 40])
def test_senza_chiave_robusta_il_backend_non_parte(value):
    out = _start(value)
    assert out.returncode != 0
    assert "InsecureConfiguration" in out.stderr
    if value:  # il messaggio di errore non ripete mai il valore
        assert value.strip() not in out.stderr or len(value.strip()) < 6


def test_con_chiave_robusta_parte():
    import secrets
    out = _start(secrets.token_urlsafe(48))
    assert out.returncode == 0 and "avviato" in out.stdout


def test_nessuna_chiave_scritta_nel_codice():
    from secrets_config import jwt_secret_problem
    assert jwt_secret_problem("netflix-admin-super-secret-key-2024")
    for path in BACKEND.rglob("*.py"):
        if "tests" in path.parts:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        # Nessun valore di riserva non vuoto per le credenziali.
        assert not re.search(r'(?:getenv|environ\.get)\(\s*"(?:JWT_SECRET|TMDB_API_KEY|STRIPE_SECRET_KEY)"\s*,\s*"[^"]+"', text), path
        assert not re.search(r'(?:getenv|environ\.get)\(\s*"(?:JWT_SECRET|TMDB_API_KEY|STRIPE_SECRET_KEY)"\s*\)\s*or\s*"', text), path


def test_log_senza_chiavi(caplog):
    from secrets_config import install_log_redaction
    install_log_redaction()
    with caplog.at_level(logging.INFO):
        logging.getLogger("prova").info("GET https://api.themoviedb.org/3/x?api_key=%s&language=it-IT", "0123456789abcdef0123456789abcdef")
        logging.getLogger("prova").warning("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.segreto.firma")
    text = caplog.text
    assert "0123456789abcdef" not in text and "segreto" not in text
    assert "[nascosto]" in text


# --- Ponte TMDB (stack completo con MongoDB) ---

class _FakeTmdb:
    def __init__(self):
        self.calls = []

    async def __call__(self, endpoint, params, headers):
        self.calls.append((endpoint, dict(params), dict(headers)))
        if endpoint == "/movie/999999999":
            return httpx.Response(404, json={"status_code": 34})
        return httpx.Response(200, json={"endpoint": endpoint, "ok": True, "echo": {k: v for k, v in params.items() if k != "api_key"}})


@pytest.fixture
def fake_tmdb(core, monkeypatch):
    fake = _FakeTmdb()
    monkeypatch.setattr(core, "_tmdb_get", fake)
    monkeypatch.setattr(core, "TMDB_API_KEY", "chiave-di-prova-0123456789abcdef")
    from services import tmdb_proxy
    tmdb_proxy._cache.clear()
    return fake


def test_ponte_tmdb_aggiunge_la_chiave_solo_lato_server(api, fake_tmdb):
    r = api.get("/api/tmdb/movie/438631?language=it-IT&append_to_response=credits,videos&api_key=dal-browser")
    assert r.status_code == 200
    assert "chiave-di-prova" not in r.text and "dal-browser" not in r.text
    assert "themoviedb" not in r.text
    assert r.headers["cache-control"].startswith("public")
    endpoint, params, _ = fake_tmdb.calls[-1]
    assert endpoint == "/movie/438631"
    assert params["api_key"] == "chiave-di-prova-0123456789abcdef"  # quella del server, non quella del browser
    assert params["append_to_response"] == "credits,videos"


def test_ponte_tmdb_usa_la_cache(api, fake_tmdb):
    for _ in range(3):
        assert api.get("/api/tmdb/genre/movie/list?language=it-IT").status_code == 200
    assert len([c for c in fake_tmdb.calls if c[0] == "/genre/movie/list"]) == 1


def test_ponte_tmdb_accetta_solo_i_percorsi_del_sito(api, fake_tmdb):
    for path in ("account", "authentication/token/new", "list/1", "movie/1/account_states", "movie/1/rating", "../3/movie/1", "tv/abc"):
        assert api.get(f"/api/tmdb/{path}").status_code == 404, path
    assert api.get("/api/tmdb/search/multi?" + "&".join(f"p{chr(97 + i)}=1" for i in range(25))).status_code == 400
    assert api.get("/api/tmdb/search/multi?query=" + "x" * 400).status_code == 400
    assert not fake_tmdb.calls


def test_ponte_tmdb_404_e_limite_per_ip(api, fake_tmdb, monkeypatch):
    assert api.get("/api/tmdb/movie/999999999").status_code == 404
    from services import tmdb_proxy
    from services.site_stats import RateLimit
    monkeypatch.setattr(tmdb_proxy, "_limit", RateLimit(limit=3, window=60.0))
    ip = {"cf-connecting-ip": "203.0.113.9"}
    codes = [api.get(f"/api/tmdb/movie/{100 + i}", headers=ip).status_code for i in range(5)]
    assert codes[:3] == [200, 200, 200] and codes[3:] == [429, 429]
    # Le risposte già in cache restano servite anche oltre il limite.
    assert api.get("/api/tmdb/movie/100", headers=ip).status_code == 200


def test_ponte_tmdb_senza_chiave_configurata(api, core, monkeypatch):
    monkeypatch.setattr(core, "TMDB_API_KEY", "")
    from services import tmdb_proxy
    tmdb_proxy._cache.clear()
    r = api.get("/api/tmdb/configuration")
    assert r.status_code == 503


def test_token_negli_indirizzi_non_finisce_nei_log():
    import base64
    from secrets_config import redact

    def part(text):
        return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")
    # JWT finto costruito qui, così nel repository non compare nessuna stringa che sembri un token.
    fake = ".".join((part('{"alg":"HS256"}'), part('{"user_id":"abc"}'), part("firma-di-prova")))
    line = f"GET /api/files/abc?auth={fake} HTTP/1.1"
    assert fake not in redact(line) and "auth=[nascosto]" in redact(line)
    assert fake not in redact(f"utente {fake}")
