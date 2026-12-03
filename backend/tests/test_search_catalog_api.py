"""Ricerca, disponibilità e catalogo delle piattaforme ufficiali.

Il database contiene l'indice reale del catalogo italiano (collezione italian_index);
TMDB è sostituito da risposte registrate per non dipendere dalla rete.
"""
from datetime import datetime, timedelta, timezone

import pytest

# Id riservati ai test, lontani da quelli reali di TMDB.
RELEASED_MOVIE, UNRELEASED_MOVIE, RELEASED_TV, COMING_MOVIE = 990_000_101, 990_000_102, 990_000_201, 990_000_301


@pytest.fixture
def seeded_index(core):
    from services.italian_catalog import VERSION

    col = core.db["italian_index"]
    now = datetime.now(timezone.utc)
    docs = [
        ("movie", RELEASED_MOVIE, True), ("movie", UNRELEASED_MOVIE, False),
        ("tv", RELEASED_TV, True), ("movie", COMING_MOVIE, False),
    ]
    for kind, tid, ok in docs:
        col.update_one(
            {"type": kind, "tmdbId": tid},
            {"$set": {"type": kind, "tmdbId": tid, "ok": ok, "v": VERSION, "checked_at": now, "logo_it": "/logo.png"}},
            upsert=True,
        )
    # L'indice tiene anche una copia in memoria: va svuotata per leggere i dati appena scritti.
    core.italian_index.mem.clear()
    yield
    col.delete_many({"tmdbId": {"$in": [d[1] for d in docs]}})
    core.italian_index.mem.clear()


def _tmdb_search(_endpoint, _params=None):
    old = "2019-05-10"
    return {
        "total_pages": 1,
        "results": [
            {"media_type": "person", "id": 1, "name": "Attore"},
            {"media_type": "movie", "id": RELEASED_MOVIE, "title": "Uscito", "release_date": old},
            {"media_type": "movie", "id": UNRELEASED_MOVIE, "title": "Non uscito", "release_date": old},
            {"media_type": "tv", "id": RELEASED_TV, "name": "Serie uscita", "first_air_date": old},
        ],
    }


def test_ricerca_mostra_solo_titoli_usciti(api, core, seeded_index, monkeypatch):
    async def fake(endpoint, params=None):
        return _tmdb_search(endpoint, params)

    monkeypatch.setattr(core, "fetch_tmdb_data", fake)
    r = api.get("/api/public/search", params={"q": "uscito"})
    assert r.status_code == 200
    ids = [i["tmdbId"] for i in r.json()["items"]]
    assert ids == [RELEASED_MOVIE, RELEASED_TV]  # niente persone, niente titoli non usciti


def test_ricerca_troppo_corta(api):
    r = api.get("/api/public/search", params={"q": "a"})
    assert r.json() == {"items": [], "total": 0}


def test_disponibilita_esclude_non_usciti_anche_se_in_arrivo(api, core, seeded_index, monkeypatch):
    # Un titolo della fila «In arrivo!» non ancora uscito non deve comparire negli elenchi.
    monkeypatch.setattr(core, "coming_keys", lambda: {f"movie:{COMING_MOVIE}"}, raising=False)
    r = api.post("/api/public/availability", json={"items": [
        {"type": "movie", "id": RELEASED_MOVIE}, {"type": "movie", "id": UNRELEASED_MOVIE},
        {"type": "tv", "id": RELEASED_TV}, {"type": "movie", "id": COMING_MOVIE}, {"type": "movie", "id": "abc"},
    ]})
    assert r.status_code == 200
    body = r.json()
    assert body["catalog_loaded"] is True
    assert body["available"] == [{"type": "movie", "id": RELEASED_MOVIE}, {"type": "tv", "id": RELEASED_TV}]
    assert body["unavailable"] == [{"type": "movie", "id": UNRELEASED_MOVIE}, {"type": "movie", "id": COMING_MOVIE}]


def test_pagina_di_dettaglio_si_apre_sempre(api):
    # Le schede (anche dei titoli in arrivo) si aprono: il filtro vale solo per gli elenchi.
    assert api.get(f"/api/public/availability/movie/{COMING_MOVIE}").json()["available"] is True


def test_elenco_piattaforme_ufficiali(api):
    r = api.get("/api/public/platforms/pages")
    assert r.status_code == 200
    items = {p["slug"]: p for p in r.json()["items"]}
    assert items["netflix"] == {"slug": "netflix", "id": 8, "name": "Netflix"}
    assert {"prime-video", "disney-plus", "apple-tv", "now", "raiplay"} <= set(items)
    assert len(items) == len(r.json()["items"])  # nessuno slug duplicato


def test_pagina_piattaforma(api, core, monkeypatch):
    seen = []
    today = datetime.now(timezone.utc).date().isoformat()

    async def fake(endpoint, params=None):
        seen.append((endpoint, dict(params or {})))
        if endpoint.startswith("/discover/"):
            kind = endpoint.rsplit("/", 1)[-1]
            return {"results": [
                {"id": 11, "title": "Con poster", "name": "Con poster", "poster_path": "/p.jpg", "release_date": "2026-01-02", "first_air_date": "2026-01-02"},
                {"id": 12, "title": "Senza poster", "poster_path": None},
            ] if kind == "movie" else []}
        return {"results": []}

    monkeypatch.setattr(core, "fetch_tmdb_data", fake)
    assert api.get("/api/public/platform/piattaforma-inventata").status_code == 404

    r = api.get("/api/public/platform/mubi")
    assert r.status_code == 200, r.text
    discover = [p for e, p in seen if e.startswith("/discover/")]
    assert discover, "la pagina deve interrogare TMDB per la piattaforma"
    for params in discover:
        # Solo la piattaforma richiesta, solo in Italia, solo titoli già usciti.
        assert params["with_watch_providers"] == 11 and params["watch_region"] == "IT"
        assert any(k.endswith(".lte") and v == today for k, v in params.items())
    payload = r.text
    assert "Con poster" in payload and "Senza poster" not in payload
