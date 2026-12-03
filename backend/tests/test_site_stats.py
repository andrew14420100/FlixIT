"""Statistiche delle visite: solo contatori aggregati, nessun dato personale."""
from services.site_stats import clean_path, device_of, referrer_host

CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"
TIZEN = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36"
IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"


def test_percorsi_senza_segreti():
    assert clean_path("/film/550-fight-club?utm_source=x#top") == "/film/550-fight-club"
    assert clean_path("/invito/AbCdEf0123456789AbCdEf0123456789xyz") == "/invito/…"
    assert clean_path("/admin/users") is None
    assert clean_path("/api/public/visit") is None
    assert clean_path("https://altro.sito/x") is None
    assert clean_path("/Serie//Breaking-Bad/") == "/serie/breaking-bad"
    assert clean_path("/x/" + "a" * 40) == "/x/…"


def test_dispositivi_e_provenienza():
    assert device_of(CHROME) == "desktop"
    assert device_of(IPHONE) == "mobile"
    assert device_of(IPAD) == "tablet"
    assert device_of(TIZEN) == "tv"
    assert referrer_host("https://www.google.com/search?q=dove+guardare") == "google.com"
    assert referrer_host("https://doveguardarlo.eu/film/1") is None
    assert referrer_host("") is None


def test_conta_visite_senza_dati_personali(api, core, make_user):
    import uuid

    _, token = make_user(role="admin", admin_role_id="lettura")
    report = lambda: api.get("/api/admin/visits?days=1", token=token).json()  # noqa: E731
    before = report()

    path = f"/film/{uuid.uuid4().hex[:6]}-titolo-di-prova"
    r = api.post("/api/public/visit", json={"path": path, "ref": "https://www.google.com/", "start": True}, headers={"user-agent": IPHONE})
    assert r.status_code == 204
    api.post("/api/public/visit", json={"path": path, "start": False}, headers={"user-agent": IPHONE})
    api.post("/api/public/visit", json={"path": path, "start": True}, headers={"user-agent": "Googlebot/2.1"})
    api.post("/api/public/visit", json={"path": "/admin/users", "start": True}, headers={"user-agent": CHROME})

    after = report()
    assert after["totals"]["views"] - before["totals"]["views"] == 2
    assert after["totals"]["visits"] - before["totals"]["visits"] == 1
    assert after["devices"]["mobile"] - before["devices"]["mobile"] == 1
    assert {"path": path, "views": 2} in after["pages"]

    # Nel database restano solo contatori: nessun IP, user agent o identificativo.
    allowed = {"day", "views", "visits", "devices", "path", "host", "expires_at"}
    for name in ("site_visits_daily", "site_visits_paths", "site_visits_refs"):
        for doc in core.db[name].find({}, {"_id": 0}):
            assert set(doc) <= allowed, (name, doc)

    assert api.get("/api/admin/visits").status_code in (401, 403)


def test_le_visualizzazioni_non_si_gonfiano_a_raffica(api, core):
    tmdb_id = 990000 + __import__("random").randint(0, 9999)
    ip = {"cf-connecting-ip": "203.0.113.77"}
    results = [api.post("/api/public/record-view", json={"tmdb_id": tmdb_id, "media_type": "movie"}, headers=ip).json() for _ in range(35)]
    assert sum(1 for r in results if r.get("success")) <= 30
    assert results[-1].get("limited") is True
    views = core.db["content_views"].find_one({"tmdbId": tmdb_id, "type": "movie"})["views"]
    assert views <= 30
    assert api.post(f"/api/content/view/film/{tmdb_id}").status_code == 400
