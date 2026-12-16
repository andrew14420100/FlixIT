"""Download fisico Premium: token monouso backend + streaming MP4 Bunny.

Bunny è simulato con un MockTransport httpx: nessun URL Bunny/HLS deve mai
comparire nelle risposte al browser, il file arriva con
Content-Disposition: attachment e le riprese Range funzionano.
"""
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import jwt
import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from services import premium_download

GUID = "3e471c70-8db0-40d1-92eb-8e46f505ce95"
HLS = f"https://vz-demo.b-cdn.net/{GUID}/playlist.m3u8"
JWT_TEST_VALUE = "segreto-di-test-download-0123456789abcdef"
FILE_BYTES = b"0123456789" * 100


class FakeCollection:
    def __init__(self):
        self.docs = []

    @staticmethod
    def _match(doc, query):
        return all(doc.get(k) == v for k, v in (query or {}).items())

    def create_index(self, *args, **kwargs):
        return None

    def insert_one(self, doc):
        self.docs.append(dict(doc))
        return SimpleNamespace(inserted_id=len(self.docs))

    def find_one(self, query=None, projection=None):
        for doc in self.docs:
            if self._match(doc, query):
                return dict(doc)
        return None

    def find_one_and_update(self, query, update, return_document=None):
        for doc in self.docs:
            if self._match(doc, query):
                doc.update(update.get("$set") or {})
                return dict(doc)
        return None

    def update_one(self, query, update):
        for doc in self.docs:
            if self._match(doc, query):
                doc.update(update.get("$set") or {})
                return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


def make_user(user_id, plan_name=None, role="user"):
    premium = {"active": False, "expiresAt": None, "plan_id": None, "plan_name": None}
    if plan_name:
        premium = {
            "active": True,
            "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
            "plan_id": plan_name.lower().split(" ")[0] + "-mensile",
            "plan_name": plan_name,
        }
    return {"id": user_id, "email": f"{user_id}@example.com", "role": role,
            "premium": premium}


@pytest.fixture()
def env(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_TEST_VALUE)
    monkeypatch.delenv("FLIXIT_BUNNY_CDN_TOKEN_KEY", raising=False)
    db = FakeDb()
    users = {
        "pro": make_user("pro", "Pro · Mensile"),
        "unlimited": make_user("unlimited", "Unlimited · Mensile"),
        "base": make_user("base", "Base · Mensile"),
        "free": make_user("free"),
        "admin": make_user("admin", role="admin"),
    }
    db["users"].docs.extend(users.values())
    state = {
        "db": db, "users": users,
        "available": {"play_2160p.mp4", "play_1440p.mp4", "play_1080p.mp4",
                      "play_720p.mp4", "original"},
        "content_type": "video/mp4",
        "created_at": datetime.now(timezone.utc) - timedelta(days=10),
        "requests": [],
    }

    def handler(request):
        state["requests"].append(str(request.url))
        name = request.url.path.rsplit("/", 1)[-1]
        if name not in state["available"]:
            return httpx.Response(404, content=b"not found")
        range_header = request.headers.get("range") or ""
        if range_header.startswith("bytes="):
            start_s, _, end_s = range_header[6:].partition("-")
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else len(FILE_BYTES) - 1
            end = min(end, len(FILE_BYTES) - 1)
            return httpx.Response(
                206, content=FILE_BYTES[start:end + 1],
                headers={"content-type": state["content_type"],
                         "content-range": f"bytes {start}-{end}/{len(FILE_BYTES)}",
                         "accept-ranges": "bytes"})
        return httpx.Response(200, content=FILE_BYTES,
                              headers={"content-type": state["content_type"],
                                       "accept-ranges": "bytes"})

    monkeypatch.setattr(
        premium_download, "_http",
        httpx.AsyncClient(transport=httpx.MockTransport(handler),
                          follow_redirects=True))

    def source_rows(media_type, tmdb_id, season=None, episode=None):
        return [{"media_type": media_type, "tmdb_id": tmdb_id, "season": season,
                 "episode": episode, "title": "Film di prova", "hls_url": HLS,
                 "created_at": state["created_at"]}]

    app = FastAPI()
    router = APIRouter()
    premium_download.register_download(router, db, source_rows)
    app.include_router(router)
    state["client"] = TestClient(app)
    return state


def auth(user_id):
    token = jwt.encode(
        {"user_id": user_id,
         "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        JWT_TEST_VALUE, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def post_download(env, user_id="pro", media_type="movie", body=None):
    return env["client"].post(f"/api/premium/download/{media_type}/123",
                              json=body or {}, headers=auth(user_id))


def test_pro_downloads_1080p_file_via_one_time_backend_token(env):
    response = post_download(env, "pro")
    assert response.status_code == 200
    data = response.json()
    # Solo percorso backend: niente URL Bunny, niente HLS, niente campo url.
    assert data["download_url"].startswith("/api/premium/download/file/")
    assert "url" not in data
    assert "b-cdn.net" not in response.text and "m3u8" not in response.text
    assert data["height"] == 1080 and data["kind"] == "mp4"
    assert data["filename"] == "Film di prova 1080p.mp4"
    assert data["size_bytes"] == len(FILE_BYTES)
    # Il probe ha chiesto solo file MP4/originale, mai la playlist.
    assert env["requests"] and all("m3u8" not in u for u in env["requests"])
    assert any(u.endswith("/play_1080p.mp4") for u in env["requests"])
    assert not any(u.endswith("/play_2160p.mp4") for u in env["requests"])

    download = env["client"].get(data["download_url"])
    assert download.status_code == 200
    assert download.content == FILE_BYTES
    assert download.headers["content-type"].startswith("video/mp4")
    disposition = download.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert "Film di prova 1080p.mp4" in disposition
    assert download.headers["accept-ranges"] == "bytes"

    # Monouso: un secondo download da zero con lo stesso token è rifiutato…
    again = env["client"].get(data["download_url"])
    assert again.status_code == 410
    # …ma la ripresa Range dello stesso download funziona.
    resumed = env["client"].get(data["download_url"],
                                 headers={"Range": "bytes=900-"})
    assert resumed.status_code == 206
    assert resumed.content == FILE_BYTES[900:]
    assert resumed.headers["content-range"] == \
        f"bytes 900-{len(FILE_BYTES) - 1}/{len(FILE_BYTES)}"


def test_unlimited_and_admin_get_4k_original_fallback(env):
    env["available"] = {"original", "play_1080p.mp4"}
    for user_id in ("unlimited", "admin"):
        response = post_download(env, user_id)
        assert response.status_code == 200
        data = response.json()
        assert data["kind"] == "original" and data["height"] == 2160
        download = env["client"].get(data["download_url"])
        assert download.status_code == 200 and download.content == FILE_BYTES


def test_base_free_and_anonymous_cannot_download(env):
    for user_id in ("base", "free"):
        response = post_download(env, user_id)
        assert response.status_code == 403
        assert response.json()["detail"]["code"] == "download_plan_required"
    anonymous = env["client"].post("/api/premium/download/movie/123", json={})
    assert anonymous.status_code == 401


def test_early_access_blocks_pro_but_not_unlimited(env):
    env["created_at"] = datetime.now(timezone.utc) - timedelta(hours=2)
    env["db"]["app_settings"].docs.append({
        "key": "early_access_since",
        "value": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()})
    blocked = post_download(env, "pro")
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "early_access"
    assert post_download(env, "unlimited").status_code == 200


def test_missing_mp4_fallback_gives_bunny_steps_never_hls(env):
    env["available"] = set()  # MP4 Fallback/Keep Original spenti su Bunny
    response = post_download(env, "unlimited")
    assert response.status_code == 503
    detail = response.json()["detail"]
    assert detail["code"] == "download_not_ready"
    for step in ("Enable MP4 Fallback", "Keep Original Files", "re-encode"):
        assert step in detail["message"]
    assert "playlist.m3u8" not in response.text


def test_hls_content_type_is_rejected(env):
    env["content_type"] = "application/vnd.apple.mpegurl"
    response = post_download(env, "pro")
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "download_not_ready"


def test_expired_and_tampered_tokens_are_gone(env):
    data = post_download(env, "pro").json()
    record = env["db"]["premium_download_tokens"].docs[0]
    record["expires_at"] = datetime.now(timezone.utc) - timedelta(minutes=1)
    assert env["client"].get(data["download_url"]).status_code == 410
    tampered = data["download_url"][:-2] + "xx"
    assert env["client"].get(tampered).status_code == 410


def test_plan_downgrade_between_click_and_download_blocks_file(env):
    data = post_download(env, "pro").json()
    env["users"]["pro"]["premium"] = make_user("pro", "Base · Mensile")["premium"]
    response = env["client"].get(data["download_url"])
    assert response.status_code == 403


def test_head_does_not_consume_token_and_episode_filename(env):
    response = post_download(env, "pro", "tv", {"season": 2, "episode": 3})
    assert response.status_code == 200
    data = response.json()
    assert data["filename"] == "Film di prova S02E03 1080p.mp4"
    head = env["client"].head(data["download_url"])
    assert head.status_code == 200
    assert head.headers["content-disposition"].startswith("attachment;")
    download = env["client"].get(data["download_url"])
    assert download.status_code == 200 and download.content == FILE_BYTES
