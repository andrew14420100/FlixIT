"""Verifica il contratto Studio, worker e scheda sul database di integrazione."""
def test_generated_trailer_lifecycle(api, make_user, monkeypatch):
    _, admin = make_user(role="superadmin")
    host = "video-demo.b-cdn.net"
    token = "test-worker-token"
    public_origin = "https://video.example.com/trailer-generati"
    monkeypatch.setenv("FLIXIT_TRAILER_BUNNY_HOST", host)
    monkeypatch.setenv("FLIXIT_TRAILER_PUBLIC_ORIGIN", public_origin)
    monkeypatch.setenv("FLIXIT_TRAILER_WORKER_TOKEN", token)
    sources = "/api/admin/torrent/sources"
    queue = "/api/internal/generated-trailers"
    tmdb_id = 99001234
    public = f"/api/public/generated-trailer/movie/{tmdb_id}"
    url = f"https://{host}/3e471c70-8db0-40d1-92eb-8e46f505ce95/playlist.m3u8"
    source = api.post(sources, token=admin, json={
        "title": "Trailer di prova", "media_type": "movie", "tmdb_id": tmdb_id,
        "hls_url": url, "trailer_duration": 120,
    })
    assert source.status_code == 200, source.text
    data = source.json()
    try:
        assert data["generated_trailer"] == {"state": "queued", "duration": 120}
        assert api.get(public).json() == {"url": None, "pending": True}
        assert api.post(f"{queue}/claim").status_code == 404
        job = api.post(f"{queue}/claim", token=token).json()["job"]
        assert (job["id"], job["url"], job["duration"]) == (data["id"], url, 120)
        assert api.post(f"{queue}/claim", token=token).json() == {"job": None}
        result_path = f"{queue}/{job['id']}"
        assert api.request("PUT", result_path, token=token, json={
            "artifact": "a" * 32, "state": "ready",
        }).status_code == 409
        result = {"artifact": job["artifact"], "state": "ready"}
        for _ in range(2):
            assert api.request("PUT", result_path, token=token, json=result).status_code == 200
        assert api.get(public).json()["url"] == f"{public_origin}/{job['artifact']}.mp4"
        assert api.request("PATCH", f"{sources}/{data['id']}", token=admin, json={"enabled": False}).status_code == 200
        assert api.get(public).json() == {"url": None, "pending": False}
    finally:
        api.request("DELETE", f"{sources}/{data['id']}", token=admin)
