import hashlib
import hmac
import json
from uuid import uuid4

import pytest

from services import bunny_stream


@pytest.mark.parametrize("automatic", [False, True])
def test_bunny_stream_import(api, core, make_user, monkeypatch, automatic):
    _, token = make_user(role="superadmin")
    secret = "bunny-read-only-test"
    host = "demo.b-cdn.net"
    guid = str(uuid4())
    library = 12345
    tmdb_id = 99001234
    url = f"https://{host}/{guid}/playlist.m3u8"
    source_id = None
    monkeypatch.setenv("FLIXIT_BUNNY_STREAM_READ_KEY", secret)
    monkeypatch.setenv("FLIXIT_BUNNY_STREAM_LIBRARY_ID", str(library))
    monkeypatch.setenv("FLIXIT_TRAILER_BUNNY_HOST", host)

    async def get_info(event, key):
        assert str(event.VideoGuid) == guid
        assert key == secret
        return {"title": f"[tmdb:movie:{tmdb_id}] Film di prova" if automatic else "Film di prova"}

    # Il router conserva la funzione TMDB registrata quando la suite avvia l'app.
    async def resolve(path, params=None):
        if not automatic:
            assert path == "/search/movie"
            return {"results": []}
        assert path == f"/movie/{tmdb_id}"
        return {"id": tmdb_id, "title": "Film di prova"}

    real_target = bunny_stream.automatic_target

    async def test_target(name, _fetch):
        return await real_target(name, resolve)

    monkeypatch.setattr(bunny_stream, "video_info", get_info)
    monkeypatch.setattr(bunny_stream, "automatic_target", test_target)
    source_path = "/api/admin/torrent/sources"

    def send(status, *, signed=True, library_id=library):
        body = json.dumps({"VideoLibraryId": library_id, "VideoGuid": guid, "Status": status}).encode()
        digest = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        headers = {"X-BunnyStream-Signature": digest if signed else "0" * 64,
                   "X-BunnyStream-Signature-Version": "v1", "X-BunnyStream-Signature-Algorithm": "hmac-sha256"}
        return api.post("/api/webhooks/bunny-stream", content=body, headers=headers)

    def imports():
        return [r for r in api.get(source_path, token=token).json()["bunny_imports"] if r["hls_url"] == url]

    def linked():
        return [r for r in api.get(source_path, token=token).json()["items"] if r["hls_url"] == url]

    try:
        assert send(3, signed=False).status_code == 401
        assert send(3, library_id=999).status_code == 403
        assert send(4).json() == {"status": "ignored"}
        assert not imports() and not linked()
        for _ in range(2):
            assert send(3).status_code == 200
        if not automatic:
            draft, = imports()
            assert not linked()
            response = api.post(source_path, token=token, json={
                "media_type": "movie", "tmdb_id": tmdb_id, "title": "Film di prova",
                "bunny_import_id": draft["id"], "hls_url": "https://wrong.example/fake.m3u8", "trailer_duration": 60,
            })
            assert response.status_code == 200, response.text
        row, = linked()
        source_id = row["id"]
        assert row["tmdb_id"] == tmdb_id
        assert not imports()
        assert row["enabled"] is True
        assert row["generated_trailer"] == {"state": "queued", "duration": 90 if automatic else 60}
        assert send(32).json() == {"status": "removed"}
        assert send(3).json() == {"status": "ignored"}
        assert not imports() and not linked()
    finally:
        if source_id:
            from bson import ObjectId
            core.db["torrent_sources"].delete_one({"_id": ObjectId(source_id)})
        else:
            core.db["torrent_sources"].delete_one({"hls_url": url})


@pytest.mark.parametrize("unique", [True, False])
def test_import_existing_bunny_videos(api, core, make_user, monkeypatch, unique):
    _, token = make_user(role="superadmin")
    secret = "bunny-read-only-test"
    host = "demo.b-cdn.net"
    library = 12345
    ready, pending, foreign, removed = (uuid4() for _ in range(4))
    monkeypatch.setenv("FLIXIT_BUNNY_STREAM_READ_KEY", secret)
    monkeypatch.setenv("FLIXIT_BUNNY_STREAM_LIBRARY_ID", str(library))
    monkeypatch.setenv("FLIXIT_TRAILER_BUNNY_HOST", host)

    def video(guid, progress=100, library_id=library):
        return {"videoLibraryId": library_id, "guid": str(guid),
                "title": "The Boys [s1] [e7] [7] [m2160p] [4K] (2019) [ID217].mp4", "encodeProgress": progress,
                "availableResolutions": "720p"}

    calls = {"page1": 0}

    async def get_page(library_id, key, page):
        assert (library_id, key) == (library, secret)
        if page == 1:
            calls["page1"] += 1
        ready_video = video(ready)
        if calls["page1"] > 1:
            # Rinominato su Bunny dopo il primo import: il titolo del pending
            # deve aggiornarsi e permettere l'associazione esplicita via TMDB.
            ready_video = {**ready_video, "title": "[tmdb:tv:76479:1:7] The Boys"}
        items = [
            # API lista Bunny: status 4 = encoding finito.
            dict(ready_video, status=4, encodeProgress=100),
            # Esclusi: transcoding in corso (3), finito solo in parte (4 al 45%),
            # stato assente con progresso incompleto, altra libreria, rimosso.
            dict(video(pending), status=3, encodeProgress=45),
            dict(video(pending), status=4, encodeProgress=45),
            video(pending, 45), video(foreign, library_id=999), video(removed),
        ]
        return bunny_stream.LibraryPage(totalItems=101, items=items if page == 1 else [])

    monkeypatch.setattr(bunny_stream, "library_page", get_page)
    real_target = bunny_stream.automatic_target

    async def resolve(path, params=None):
        if path == "/search/tv":
            assert params["query"] == "The Boys"
            assert params["first_air_date_year"] == "2019"
            results = [{"id": 76479, "name": "The Boys"}]
            if not unique:
                results.append({"id": 99999, "name": "The Boys"})
            return {"results": results, "total_pages": 1}
        if path == "/tv/76479":
            return {"id": 76479, "name": "The Boys"}
        assert path == "/tv/76479/season/1/episode/7"
        return {"episode_number": 7}

    async def test_target(name, _fetch):
        return await real_target(name, resolve)

    monkeypatch.setattr(bunny_stream, "automatic_target", test_target)
    sources = core.db["torrent_sources"]
    removed_id = bunny_stream.source_id(library, removed)
    sources.insert_one({"_id": removed_id, "bunny_state": "removed", "enabled": False})
    path = "/api/admin/torrent/sources/bunny/import"
    try:
        assert api.post(path).status_code in (401, 403)
        response = api.post(path, token=token)
        assert response.status_code == 200, response.text
        assert response.json() == {"imported": 1, "linked": int(unique), "next_page": 2}
        # Secondo passaggio: se ambiguo, la rinomina su Bunny ha aggiornato
        # il titolo del pending e ora l'associazione esplicita riesce.
        assert api.post(path, token=token).json() == {"imported": 0, "linked": int(not unique), "next_page": 2}
        assert api.post(f"{path}?page=2", token=token).json() == {"imported": 0, "linked": 0, "next_page": None}
        result = sources.find_one({"_id": bunny_stream.source_id(library, ready)})
        assert result["hls_url"] == f"https://{host}/{ready}/playlist.m3u8"
        assert result["quality"] == "720p"
        # In entrambi i casi alla fine è collegato: subito se il titolo è
        # univoco, al secondo passaggio (dopo la rinomina) se è ambiguo.
        assert api.get("/api/public/torrent/qualities").json()["tv:76479:1:7"] == 720
        assert result["bunny_state"] == "linked" and result["enabled"] is True
        assert (result["title"], result["tmdb_id"], result["season"], result["episode"]) == ("The Boys", 76479, 1, 7)
        assert result["generated_trailer"] == {"state": "queued", "duration": 90}
        assert sources.find_one({"_id": removed_id})["bunny_state"] == "removed"
        assert not sources.find_one({"_id": {"$in": [bunny_stream.source_id(library, pending), bunny_stream.source_id(library, foreign)]}})
    finally:
        sources.delete_many({"_id": {"$in": [bunny_stream.source_id(library, guid) for guid in (ready, pending, foreign, removed)]}})
