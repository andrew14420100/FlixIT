"""Regressione degli arresti per memoria esaurita (Render, 5 dicembre 2026).

Prima della correzione ogni richiesta SEO di un crawler lasciava nella cache TMDB condivisa
la scheda completa del titolo con tutti i crediti (fino a ~800 KB in Python ciascuna), fino a
4000 voci: con un titolo diverso ogni ~2 secondi il processo superava i 512 MiB in ~40 minuti.
"""
import httpx
import pytest

from tests.conftest import requires_db

pytestmark = requires_db


class _Tmdb:
    def __init__(self, fail=False):
        self.calls = 0
        self.fail = fail

    async def __call__(self, endpoint, params, headers):
        self.calls += 1
        if self.fail:
            raise httpx.ConnectError("TMDB giù")
        if endpoint == "/configuration":
            return httpx.Response(200, json={"images": {}})
        if endpoint.endswith("/999999999"):
            return httpx.Response(404, json={"status_code": 34})
        tid = int(endpoint.rsplit("/", 1)[1])
        crew = [{"id": i, "name": f"Tecnico {i}", "job": "Grip", "department": "Crew", "credit_id": "x" * 24} for i in range(600)]
        return httpx.Response(200, json={"id": tid, "title": f"Film {tid}", "overview": "Trama",
                                         "credits": {"cast": [{"name": "Attrice"}], "crew": crew},
                                         "watch/providers": {"results": {}}})


@pytest.fixture
def tmdb(core, monkeypatch):
    fake = _Tmdb()
    monkeypatch.setattr(core, "_tmdb_get", fake)
    monkeypatch.setattr(core, "TMDB_API_KEY", "chiave-di-prova-0123456789abcdef")
    core._tmdb_breaker.update(failures=0, open_until=0.0)
    return fake


def test_seo_non_trattiene_le_schede_complete(api, core, tmdb):
    before = core._tmdb_cache.bytes
    for tid in range(700_000, 700_060):
        r = api.get(f"/api/public/seo/movie/{tid}")
        assert r.status_code == 200
        assert r.json()["title"].startswith(f"Dove guardare Film {tid}")
    assert core._tmdb_cache.bytes == before  # nessuna scheda da ~100 KB lasciata in memoria
    seo = __import__("services.bounded_cache", fromlist=["x"]).all_stats()["seo"]
    assert seo["mib_stimati"] < 1  # restano solo i riepiloghi da pochi KB


def test_seo_usa_la_propria_cache(api, tmdb):
    api.get("/api/public/seo/movie/700500")
    calls = tmdb.calls
    api.get("/api/public/seo/movie/700500")
    assert tmdb.calls == calls


def test_seo_distingue_titolo_inesistente_da_tmdb_irraggiungibile(api, core, tmdb, monkeypatch):
    assert api.get("/api/public/seo/movie/999999999").status_code == 404
    monkeypatch.setattr(core, "_tmdb_get", _Tmdb(fail=True))
    core._tmdb_cache.clear()
    r = api.get("/api/public/seo/movie/700900")
    assert r.status_code == 503  # errore temporaneo: Cloudflare non deve memorizzare un falso 404
    assert r.headers.get("retry-after") == "30"
    core._tmdb_breaker.update(failures=0, open_until=0.0)


def test_cache_tmdb_rispetta_il_budget_in_byte(api, core, tmdb):
    core._tmdb_cache.clear()
    for tid in range(710_000, 710_400):
        api.loop.run_until_complete(core.fetch_tmdb_data(f"/movie/{tid}"))
    assert core._tmdb_cache.bytes <= core._tmdb_cache.max_bytes
    assert core._tmdb_cache.evictions > 0


def test_salute_distingue_processo_e_dipendenze(api):
    salute = api.get("/api/health").json()
    assert salute["status"] == "healthy"
    # L'istante di avvio resta fisso finché il processo vive: il monitoraggio lo usa per riconoscere i riavvii.
    assert salute["avviato"] and api.get("/api/health").json()["avviato"] == salute["avviato"]
    r = api.get("/api/health/ready")
    body = r.json()
    assert r.status_code == 200 and body["checks"]["database"] == "ok"
    assert body["status"] in ("ready", "degraded")
    assert r.headers["cache-control"] == "no-store"


def test_dettagli_di_salute_solo_superadmin(api, make_user):
    _, user_token = make_user(role="user")
    assert api.get("/api/admin/health/details", token=user_token).status_code in (401, 403)
    _, token = make_user(role="superadmin")
    r = api.get("/api/admin/health/details", token=token)
    assert r.status_code == 200
    assert "tmdb" in r.json()["cache"] and r.json()["rss_mib"] > 0


def test_lavori_in_background_non_bloccano_gli_utenti(api, core, monkeypatch):
    """Dopo un avvio la ricostruzione della home faceva attendere righe e ricerca fino a 27 s."""
    import asyncio
    import contextvars
    import time as _time

    class SlowClient:
        async def get(self, url, params=None, headers=None):
            await asyncio.sleep(0.3)
            return httpx.Response(200, json={"ok": True})

    monkeypatch.setattr(core, "tmdb_client", lambda: SlowClient())
    core._tmdb_breaker.update(failures=0, open_until=0.0)

    async def scenario():
        async def background(i):
            core.run_in_background_priority()
            await core._tmdb_get(f"/bg/{i}", {}, {})
        jobs = [asyncio.create_task(background(i), context=contextvars.copy_context()) for i in range(40)]
        await asyncio.sleep(0.05)
        start = _time.perf_counter()
        await core._tmdb_get("/utente", {}, {})
        waited = _time.perf_counter() - start
        await asyncio.gather(*jobs)
        return waited

    waited = api.loop.run_until_complete(scenario())
    assert waited < 0.9  # 40 richieste di servizio occupano al massimo 4 posti su 16


def test_errori_del_browser_senza_dati_personali(api, make_user):
    r = api.post("/api/public/client-errors", json={
        "kind": "error", "message": "TypeError: x is undefined token=abc123", "line": 12,
        "source": "https://doveguardarlo.eu/static/js/main.js?v=1&auth=segreto", "page": "/browse/movie/603?q=privato",
        "release": "2.25.1", "browser": "Chrome 131"})
    assert r.status_code == 204
    _, token = make_user(role="superadmin")
    data = api.get("/api/admin/health/details", token=token).json()["errori_browser"]
    last = data["ultimi"][-1]
    assert last["file"] == "/static/js/main.js" and last["pagina"] == "/browse/movie/603"
    assert "abc123" not in last["messaggio"] and "segreto" not in str(data)
    # Limite per IP: oltre 20 al minuto si risponde in silenzio senza registrare.
    for _ in range(25):
        api.post("/api/public/client-errors", json={"message": "ripetuto"}, headers={"cf-connecting-ip": "10.9.9.9"})
    data = api.get("/api/admin/health/details", token=token).json()["errori_browser"]
    assert sum(1 for e in data["piu_frequenti"] if e["messaggio"] == "ripetuto" for _ in [0]) <= 1
    assert next(e for e in data["piu_frequenti"] if e["messaggio"] == "ripetuto")["volte"] == 20
