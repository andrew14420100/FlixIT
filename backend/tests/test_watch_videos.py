"""Video YouTube per «Guarda»: importazione in blocco (anche 40.000 righe), lettura pubblica, permessi."""
import time

from services.watch_videos import parse_rows, youtube_id

VID = "dQw4w9WgXcQ"


def test_riconosce_id_e_link():
    for value in (VID, f"https://www.youtube.com/watch?v={VID}&t=30", f"https://youtu.be/{VID}", f"https://www.youtube.com/shorts/{VID}",
                  f"https://www.youtube-nocookie.com/embed/{VID}?autoplay=1"):
        assert youtube_id(value) == VID, value
    for value in ("", "abc", f"https://example.com/watch?v={VID}", "https://www.youtube.com/watch?v=short"):
        assert youtube_id(value) is None, value


def test_csv_con_intestazione_punto_e_virgola_ed_errori():
    rows, errors = parse_rows(
        "tipo;tmdb_id;youtube;stagione;episodio;titolo\n"
        f"film;603;https://youtu.be/{VID};;;Matrix\nserie;1396;{VID};1;2;BB\ntv;1396;{VID};;;\nxx;1;{VID}\nmovie;abc;{VID}\nmovie;5;zzz\n"
    )
    assert [(r["media_type"], r["tmdb_id"], r["season"], r["episode"]) for r in rows] == [("movie", 603, None, None), ("tv", 1396, 1, 2)]
    assert [line for line, _ in errors] == [4, 5, 6, 7]


def _csv(n, start=900_000_000, video=VID):
    return "\n".join(f"movie,{start + i},{video}" for i in range(n))


def test_importazione_di_40000_righe_e_lettura_pubblica(api, core, make_user):
    _, token = make_user(role="superadmin")
    col = core.db["watch_videos"]
    col.delete_many({"tmdb_id": {"$gte": 900_000_000}})
    try:
        t0 = time.monotonic()
        r = api.post("/api/admin/watch-videos/import", token=token, json={"csv": _csv(40_000)})
        took = time.monotonic() - t0
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["valid"] == 40_000 and body["created"] == 40_000 and body["invalid"] == 0
        assert took < 60, took
        # Reimportare aggiorna senza doppioni.
        r = api.post("/api/admin/watch-videos/import", token=token, json={"csv": _csv(10, video="aaaaaaaaaaa")})
        assert r.json()["updated"] == 10 and r.json()["created"] == 0
        assert col.count_documents({"tmdb_id": {"$gte": 900_000_000}}) == 40_000

        pub = api.get("/api/public/watch-video/movie/900000005")
        assert pub.status_code == 200 and pub.json()["youtube_id"] == "aaaaaaaaaaa"
        assert pub.headers["cache-control"].startswith("public")
        assert api.get("/api/public/watch-video/movie/900099999").status_code == 404

        # Ricerca e pagine da 50 per l'admin.
        page = api.get("/api/admin/watch-videos?q=900000005", token=token).json()
        assert page["total"] == 1 and page["items"][0]["youtube_id"] == "aaaaaaaaaaa"
        listing = api.get("/api/admin/watch-videos?page=2", token=token).json()
        assert len(listing["items"]) == 50 and listing["pages"] >= 800

        # Disattivato: «Guarda» sparisce.
        row_id = page["items"][0]["id"]
        assert api.request("PATCH", f"/api/admin/watch-videos/{row_id}", token=token, json={"enabled": False}).status_code == 200
        assert api.get("/api/public/watch-video/movie/900000005").status_code == 404
        assert api.request("DELETE", f"/api/admin/watch-videos/{row_id}", token=token).status_code == 200
    finally:
        col.delete_many({"tmdb_id": {"$gte": 900_000_000}})


def test_serie_primo_episodio_disponibile(api, core, make_user):
    _, token = make_user(role="superadmin")
    col = core.db["watch_videos"]
    try:
        api.post("/api/admin/watch-videos/import", token=token,
                 json={"csv": f"tv,950000001,{VID},2,3\ntv,950000001,{VID},1,4\ntv,950000001,{VID},1,2"})
        first = api.get("/api/public/watch-video/tv/950000001").json()
        assert (first["season"], first["episode"]) == (1, 2)
        assert api.get("/api/public/watch-video/tv/950000001/2/3").json()["youtube_id"] == VID
        assert api.get("/api/public/watch-video/tv/950000001/9/9").status_code == 404
    finally:
        col.delete_many({"tmdb_id": 950000001})


def test_video_gestiti_da_admin_e_superadmin_non_dagli_utenti(api, core, make_user):
    _, user_token = make_user(role="user")
    _, editor_token = make_user(role="admin", admin_role_id="redazione")
    _, reader_token = make_user(role="admin", admin_role_id="lettura")
    _, admin_token = make_user(role="admin", admin_role_id="completo")
    for token in (None, user_token):
        r = api.post("/api/admin/watch-videos/import", token=token, json={"csv": f"movie,950000002,{VID}"})
        assert r.status_code in (401, 403), (token is None, r.status_code)
        assert api.get("/api/admin/watch-videos", token=token).status_code in (401, 403)
    col = core.db["watch_videos"]
    try:
        # Editor limitato alla sua area: catalogo sì (Video Guarda è catalogo), il resto no.
        assert api.post("/api/admin/watch-videos/import", token=editor_token, json={"csv": f"movie,950000002,{VID}"}).status_code == 200
        assert api.get("/api/admin/watch-videos?q=950000002", token=editor_token).json()["total"] == 1
        # Sola lettura: vede, non importa.
        assert api.get("/api/admin/watch-videos?q=950000002", token=reader_token).json()["total"] == 1
        assert api.post("/api/admin/watch-videos/import", token=reader_token, json={"csv": f"movie,950000002,{VID}"}).status_code == 403
        # Amministratore completo = superadmin: importa e legge come lui.
        r = api.post("/api/admin/watch-videos/import", token=admin_token, json={"csv": f"movie,950000002,{VID}"})
        assert r.status_code == 200, r.text
        assert api.get("/api/admin/watch-videos?q=950000002", token=admin_token).json()["total"] == 1
    finally:
        col.delete_many({"tmdb_id": 950000002})
