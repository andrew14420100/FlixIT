"""HTTP regression tests for the authorized local library; no external media."""
import http.client
import importlib.util
import json
from pathlib import Path
import threading
import time
from urllib.parse import urlsplit

import pytest


@pytest.fixture
def library(tmp_path, monkeypatch):
    path = Path(__file__).resolve().parents[2] / "local-video" / "server.py"
    spec = importlib.util.spec_from_file_location("dg_local_video_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    (tmp_path / "movie").mkdir()
    for key in ("123", "124"):
        (tmp_path / "movie" / (key + ".mp4")).write_bytes(b"0123456789")
    monkeypatch.setattr(module, "ROOT", tmp_path)
    server = module.ThreadingHTTPServer(("127.0.0.1", 0), module.Handler)
    port = server.server_port
    monkeypatch.setattr(module, "PORT", port)
    monkeypatch.setattr(module, "BASE", f"http://127.0.0.1:{port}")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    def request(path, method="GET", headers=None):
        with_connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            with_connection.request(method, path, headers=headers or {})
            response = with_connection.getresponse()
            return response.status, dict((k.lower(), v) for k, v in response.getheaders()), response.read()
        finally:
            with_connection.close()

    try:
        yield module, request
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def resolve(request):
    status, headers, body = request("/api/player/movie/123")
    assert status == 200 and headers["cache-control"] == "no-store"
    url = urlsplit(json.loads(body)["stream"])
    return url.path + "?" + url.query


def test_signed_media_range_and_head(library):
    _, request = library
    url = resolve(request)
    status, headers, body = request(url, headers={"Range": "bytes=2-5"})
    assert status == 206 and body == b"2345"
    assert headers["content-range"] == "bytes 2-5/10"
    assert headers["cache-control"] == "private, no-store"
    status, headers, body = request(url, method="HEAD")
    assert status == 200 and headers["content-length"] == "10" and body == b""
    status, headers, _ = request(url, headers={"Range": "bytes=999-"})
    assert status == 416 and headers["cache-control"] == "private, no-store"


def test_rejects_missing_tampered_expired_and_ambiguous_signature(library):
    module, request = library
    url = resolve(request)
    assert request("/media/movie/123.mp4")[0] == 403
    assert request(url.replace("/123.mp4", "/124.mp4"))[0] == 403
    assert request(url + "&token=other")[0] == 403
    assert request(url + "&token=")[0] == 403
    assert request(url + "&expires=")[0] == 403
    expires = int(time.time()) - 1
    signed = module.signature("movie/123", expires)
    assert request(f"/media/movie/123.mp4?expires={expires}&token={signed}")[0] == 403
    assert request(url, headers={"Origin": "https://foreign.test"})[0] == 403
