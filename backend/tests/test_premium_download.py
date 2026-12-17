"""Download fisico Premium: token monouso backend + streaming MP4 Bunny.

Bunny è simulato con un MockTransport httpx: nessun URL Bunny/HLS deve mai
comparire nelle risposte al browser, il file arriva con
Content-Disposition: attachment e le riprese Range funzionano.
"""
import os
from pathlib import Path
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import jwt
import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from services import hls_remux, premium_download

GUID = "3e471c70-8db0-40d1-92eb-8e46f505ce95"
HLS = f"https://vz-demo.b-cdn.net/{GUID}/playlist.m3u8"
JWT_TEST_VALUE = "segreto-di-test-download-0123456789abcdef"
FILE_BYTES = b"0123456789" * 100
MKV_BYTES = b"\x1a\x45\xdf\xa3" + b"mkv-original" * 80
REMUX_BYTES = b"\x00\x00\x00\x18ftypiso6" + b"2k-remux" * 80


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
        "cinema": {**make_user("cinema", "Unlimited · Mensile"),
                   "unlimited_cinema": {"active": True, "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()}},
    }
    db["users"].docs.extend(users.values())
    state = {
        "db": db, "users": users,
        "available": {"play_2160p.mp4", "play_1440p.mp4", "play_1080p.mp4",
                      "play_720p.mp4", "original"},
        "content_type": "video/mp4",
        "created_at": datetime.now(timezone.utc) - timedelta(days=10),
        "requests": [], "manifest_1440": True, "manifest_evil": False,
    }

    def handler(request):
        state["requests"].append(str(request.url))
        path = request.url.path
        name = path.rsplit("/", 1)[-1]
        if path.endswith("/playlist.m3u8"):
            if not state["manifest_1440"]:
                return httpx.Response(404, content=b"not found")
            variant = "https://evil.example/steal.m3u8" if state["manifest_evil"] else "1440p/video.m3u8"
            master = f"""#EXTM3U
#EXT-X-VERSION:6
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Italiano",LANGUAGE="it",DEFAULT=YES,URI="audio/audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080,AUDIO="audio"
1080p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=2560x1066,AUDIO="audio"
{variant}
#EXT-X-STREAM-INF:BANDWIDTH=20000000,RESOLUTION=3840x2160,AUDIO="audio"
2160p/video.m3u8
"""
            return httpx.Response(200, content=master.encode(),
                                  headers={"content-type": "application/vnd.apple.mpegurl"})
        if path.endswith(("/1440p/video.m3u8", "/audio/audio.m3u8")):
            segment = "seg0.ts" if "/1440p/" in path else "aseg0.ts"
            media = f"#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\n{segment}\n#EXT-X-ENDLIST\n"
            return httpx.Response(200, content=media.encode(),
                                  headers={"content-type": "application/vnd.apple.mpegurl"})
        payload = MKV_BYTES if name == "original" and state.get("original_is_mkv", True) else FILE_BYTES
        if name not in state["available"]:
            return httpx.Response(404, content=b"not found")
        range_header = request.headers.get("range") or ""
        if range_header.startswith("bytes="):
            start_s, _, end_s = range_header[6:].partition("-")
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else len(FILE_BYTES) - 1
            end = min(end, len(payload) - 1)
            return httpx.Response(
                206, content=payload[start:end + 1],
                headers={"content-type": state["content_type"],
                         "content-range": f"bytes {start}-{end}/{len(payload)}",
                         "accept-ranges": "bytes"})
        return httpx.Response(200, content=payload,
                              headers={"content-type": state["content_type"],
                                       "accept-ranges": "bytes"})

    monkeypatch.setattr(
        premium_download, "_http",
        httpx.AsyncClient(transport=httpx.MockTransport(handler),
                          follow_redirects=True))
    import tempfile
    fake_ffmpeg = Path(tempfile.mkdtemp()) / "ffmpeg"
    fake_ffmpeg.write_text(
        "#!/bin/sh\n"
        "printf '\\000\\000\\000\\030ftypiso6'\n"
        "printf '2k-remux%.0s' $(seq 1 80)\n")
    fake_ffmpeg.chmod(0o755)
    state["fake_ffmpeg"] = fake_ffmpeg
    monkeypatch.setattr(hls_remux, "ffmpeg_exe", lambda: str(fake_ffmpeg))

    def source_rows(media_type, tmdb_id, season=None, episode=None):
        return [{"media_type": media_type, "tmdb_id": tmdb_id, "season": season,
                 "episode": episode, "title": "Film di prova", "quality": state.get("quality", "2160p"), "hls_url": HLS,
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


def test_unlimited_2k_cinema_and_admin_4k_mkv_original(env):
    env["available"] = {"original", "play_1440p.mp4", "play_1080p.mp4"}
    unlimited = post_download(env, "unlimited").json()
    assert unlimited["height"] == 1440 and unlimited["filename"] == "Film di prova 2K.mp4"
    assert unlimited["kind"] == "hls_remux" and unlimited["size_bytes"] is None
    assert "b-cdn.net" not in str(unlimited) and "m3u8" not in str(unlimited)
    assert not any(u.endswith("/play_1440p.mp4") for u in env["requests"])
    blocked = post_download(env, "unlimited", body={"quality_height": 2160})
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["required_plan"] == "unlimited_cinema"
    for user_id in ("cinema", "admin"):
        response = post_download(env, user_id, body={"quality_height": 2160})
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["kind"] == "original" and data["height"] == 2160
        assert data["filename"] == "Film di prova 4K UHD MKV.mkv"
        download = env["client"].get(data["download_url"])
        assert download.status_code == 200 and download.content == MKV_BYTES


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
    env["manifest_1440"] = False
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


def test_download_options_all_qualities_locked_and_mkv_truth(env):
    response = env["client"].get("/api/premium/download/options/movie/123", headers=auth("unlimited"))
    assert response.status_code == 200, response.text
    options = {o["height"]: o for o in response.json()["options"]}
    assert [options[h]["label"] for h in (720, 1080, 1440, 2160)] == ["720p", "1080p", "2K", "4K UHD MKV"]
    assert all(options[h]["available"] and options[h]["allowed"] for h in (720, 1080, 1440))
    assert options[2160]["available"] is True and options[2160]["allowed"] is False
    assert options[2160]["required_plan"] == "unlimited_cinema"
    assert options[2160]["filename"] == "Film di prova 4K UHD MKV.mkv"
    env["original_is_mkv"] = False
    options = {o["height"]: o for o in env["client"].get("/api/premium/download/options/movie/123", headers=auth("cinema")).json()["options"]}
    assert options[2160]["available"] is False
    assert "Keep Original Files" in options[2160]["locked_reason"]
    missing = post_download(env, "cinema", body={"quality_height": 2160})
    assert missing.status_code == 503
    assert missing.json()["detail"]["code"] == "download_mkv_not_available"


def test_selected_quality_and_series_filename(env):
    data = post_download(env, "cinema", "tv", {"season": 2, "episode": 1, "quality_height": 720}).json()
    assert data["height"] == 720 and data["filename"] == "Film di prova S02E01 720p.mp4"


def test_original_mkv_below_4k_is_not_labelled_4k(env):
    env["quality"] = "1440p"
    options = {o["height"]: o for o in env["client"].get("/api/premium/download/options/movie/123", headers=auth("cinema")).json()["options"]}
    assert options[2160]["available"] is False


def test_2k_remux_stream_headers_range_and_one_time(env):
    data = post_download(env, "unlimited", body={"quality_height": 1440}).json()
    assert data["filename"] == "Film di prova 2K.mp4"
    head = env["client"].head(data["download_url"])
    assert head.status_code == 200
    assert head.headers["accept-ranges"] == "none"
    assert "content-length" not in head.headers
    ranged = env["client"].get(data["download_url"], headers={"Range": "bytes=100-"})
    assert ranged.status_code == 416
    assert ranged.headers["accept-ranges"] == "none"
    download = env["client"].get(data["download_url"])
    assert download.status_code == 200
    assert download.content == REMUX_BYTES
    assert download.headers["content-type"].startswith("video/mp4")
    assert "Film di prova 2K.mp4" in download.headers["content-disposition"]
    assert "content-range" not in download.headers
    assert env["client"].get(data["download_url"]).status_code == 410
    assert env["client"].get(
        data["download_url"], headers={"Range": "bytes=100-"}).status_code == 410


def test_2k_only_unlimited_admin_and_series_filename(env):
    blocked = post_download(env, "pro", body={"quality_height": 1440})
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["required_plan"] == "unlimited"
    guest = {o["height"]: o for o in env["client"].get(
        "/api/premium/download/options/movie/123").json()["options"]}
    assert guest[1440]["available"] is True and guest[1440]["allowed"] is False
    assert guest[1440]["locked_reason"] == "Accedi e attiva Unlimited"
    pro = {o["height"]: o for o in env["client"].get(
        "/api/premium/download/options/movie/123", headers=auth("pro")).json()["options"]}
    assert pro[1440]["available"] is True and pro[1440]["allowed"] is False
    assert pro[1440]["locked_reason"] == "Disponibile con Unlimited"
    series = post_download(
        env, "admin", "tv", {"season": 2, "episode": 1, "quality_height": 1440}).json()
    assert series["filename"] == "Film di prova S02E01 2K.mp4"


def test_2k_manifest_absent_or_ssrf_is_unavailable(env):
    env["manifest_1440"] = False
    options = {o["height"]: o for o in env["client"].get(
        "/api/premium/download/options/movie/123", headers=auth("unlimited")).json()["options"]}
    assert options[1440]["available"] is False
    missing = post_download(env, "unlimited", body={"quality_height": 1440})
    assert missing.status_code == 503
    assert missing.json()["detail"]["code"] == "download_2k_not_available"
    env["manifest_1440"] = True
    env["manifest_evil"] = True
    evil = post_download(env, "unlimited", body={"quality_height": 1440})
    assert evil.status_code == 503
    assert evil.json()["detail"]["code"] == "download_2k_not_available"


def test_hls_remux_sanitizer_and_command_are_locked_down(tmp_path):
    master = """#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",DEFAULT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=2560x1440,AUDIO="a"
1440p/video.m3u8
"""
    variant = hls_remux.select_1440_variant(master, HLS, "vz-demo.b-cdn.net", GUID)
    assert variant["url"].endswith(f"/{GUID}/1440p/video.m3u8")
    assert variant["audio_url"].endswith(f"/{GUID}/audio.m3u8")
    media = """#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x1234
#EXTINF:6,
seg0.ts
#EXT-X-ENDLIST
"""
    clean = hls_remux.sanitize_media_playlist(
        media, variant["url"], "vz-demo.b-cdn.net", GUID)
    assert f"https://vz-demo.b-cdn.net/{GUID}/1440p/seg0.ts" in clean
    assert f"https://vz-demo.b-cdn.net/{GUID}/1440p/key.bin" in clean
    with pytest.raises(hls_remux.RemuxUnavailable):
        hls_remux.sanitize_media_playlist(
            media.replace("seg0.ts", "https://evil.example/seg0.ts"),
            variant["url"], "vz-demo.b-cdn.net", GUID)
    command = hls_remux.ffmpeg_command(
        "/usr/bin/ffmpeg", tmp_path / "video.m3u8", tmp_path / "audio.m3u8",
        "https://doveguardarlo.eu/")
    assert command[command.index("-c") + 1] == "copy"
    assert "+frag_keyframe+empty_moov+default_base_moof" in command
    assert "file,https,tls,tcp,crypto" in command
    assert any("max_redirects=0" in part for part in command)
    assert command[-1] == "pipe:1"


def test_2k_first_chunk_timeout_unclaims_token(env, monkeypatch):
    env["fake_ffmpeg"].write_text("#!/bin/sh\nsleep 2\n")
    env["fake_ffmpeg"].chmod(0o755)
    monkeypatch.setattr(hls_remux, "remux_first_chunk_timeout_seconds", lambda: 0.1)
    data = post_download(env, "unlimited", body={"quality_height": 1440}).json()
    response = env["client"].get(data["download_url"])
    assert response.status_code == 502
    assert response.json()["detail"]["code"] == "download_2k_failed"
    assert env["db"]["premium_download_tokens"].docs[0]["used_at"] is None
