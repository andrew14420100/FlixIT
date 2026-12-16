"""Accesso anticipato 24h e download Bunny: logica pura, senza DB/rete."""
from datetime import datetime, timedelta, timezone

import premium
from services import entitlements as ent

NOW = datetime(2026, 12, 15, 23, 0, tzinfo=timezone.utc)
SINCE = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
GUID = "3e471c70-8db0-40d1-92eb-8e46f505ce95"
HLS = f"https://vz-demo.b-cdn.net/{GUID}/playlist.m3u8"


def user(plan_name=None, role="user"):
    premium_doc = {"active": False, "expiresAt": None, "plan_id": None, "plan_name": None}
    if plan_name:
        premium_doc = {"active": True,
                       "expiresAt": (NOW + timedelta(days=30)).isoformat(),
                       "plan_id": plan_name.lower().split(" ")[0] + "-mensile",
                       "plan_name": plan_name}
    return {"id": "u1", "role": role, "premium": premium_doc}


def test_early_window_only_new_content_after_activation():
    added = SINCE + timedelta(hours=1)
    window = ent.early_window(added, now=added + timedelta(hours=2), since=SINCE)
    assert window["active"] is True
    assert window["available_at"] == (added + timedelta(hours=24)).isoformat()
    # Dopo 24 ore non è più anticipato.
    assert ent.early_window(added, now=added + timedelta(hours=24),
                            since=SINCE)["active"] is False
    # Vecchi titoli (prima dell'attivazione, o senza data): mai bloccati.
    assert ent.early_window(SINCE - timedelta(minutes=1), now=NOW, since=SINCE) is None
    assert ent.early_window(None, now=NOW, since=SINCE) is None
    assert ent.early_window("non-una-data", now=NOW, since=SINCE) is None
    # Interruttore spento.
    assert ent.early_window(added, now=NOW, since=SINCE, hours=0) is None


def test_early_state_locked_except_unlimited_and_admins():
    rows = [{"created_at": (NOW - timedelta(hours=3)).isoformat()}]
    for account, locked in (
        (user(), True), (user("Base · Mensile"), True),
        (user("Pro · Mensile"), True), (user("Unlimited · Mensile"), False),
        (user(role="admin"), False), (user(role="superadmin"), False),
        (None, True),
    ):
        state = ent.early_state_for_rows(rows, account, since=SINCE, now=NOW)
        assert state["locked"] is locked
        assert state["required_plan"] == "unlimited"
    # Episodio vecchio con sorgente duplicata nuova: conta la prima aggiunta.
    rows.append({"created_at": (SINCE - timedelta(days=2)).isoformat()})
    assert ent.early_state_for_rows(rows, user(), since=SINCE, now=NOW) is None


def test_download_candidates_respect_plan_cap():
    pro = ent.download_candidates(HLS, 1080)
    assert [c["height"] for c in pro] == [1080, 720, 480, 360, 240]
    assert pro[0]["url"] == f"https://vz-demo.b-cdn.net/{GUID}/play_1080p.mp4"
    unlimited = ent.download_candidates(HLS, 2160)
    assert unlimited[0]["url"].endswith("/play_2160p.mp4")
    assert unlimited[1]["kind"] == "original"
    assert unlimited[1]["url"].endswith("/original")
    assert [c["height"] for c in unlimited] == [2160, 2160, 1440, 1080, 720, 480, 360, 240]
    # Admin esente (cap None): stesso tetto massimo.
    assert ent.download_candidates(HLS, None)[0]["height"] == 2160
    # Solo playlist Bunny principali: niente proxy generico.
    assert ent.download_candidates("https://example.org/video.m3u8", 2160) == []
    assert ent.download_candidates(f"https://vz-demo.b-cdn.net/{GUID}/720p/video.m3u8", 2160) == []
    assert ent.download_candidates("", 2160) == []


def test_sign_bunny_url_advanced_token():
    url = ent.sign_bunny_url(f"https://vz-demo.b-cdn.net/{GUID}/play_1080p.mp4",
                             "chiave-segreta", 1893456000)
    assert url.startswith(f"https://vz-demo.b-cdn.net/{GUID}/play_1080p.mp4?token=HS256-")
    assert url.endswith("&expires=1893456000")
    assert "chiave-segreta" not in url
    # Senza chiave configurata l'URL resta com'è (token auth spenta).
    import os
    os.environ.pop("FLIXIT_BUNNY_CDN_TOKEN_KEY", None)
    assert ent.maybe_sign_bunny_url(HLS) == (HLS, None)


def test_download_filename():
    assert ent.download_filename("Film: Uno", None, None, "1080p") == "Film Uno 1080p.mp4"
    assert ent.download_filename("Serie", 2, 3, "4K UHD") == "Serie S02E03 4K UHD.mp4"
    assert ent.download_filename("", 1, 1, "", "mkv") == "doveguardarlo S01E01.mkv"


def test_download_token_is_signed_and_reveals_no_bunny_url(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "segreto-di-test-download-0123456789abcdef")
    token = ent.issue_download_token("jti-1", "u1", NOW + timedelta(minutes=5))
    payload = ent.verify_download_token(token)
    assert payload["jti"] == "jti-1" and payload["sub"] == "u1"
    # Nel token non c'è nessun URL Bunny/HLS da copiare.
    assert "b-cdn" not in token and "m3u8" not in token
    assert ent.verify_download_token(token[:-2] + "xx") is None
    assert ent.verify_download_token("") is None
    # Non è un token di accesso: firmato con chiave derivata, non JWT_SECRET.
    import jwt
    try:
        jwt.decode(token, "segreto-di-test-download-0123456789abcdef",
                   algorithms=["HS256"], options={"verify_exp": False})
        raise AssertionError("il token download non deve valere come accesso")
    except jwt.InvalidSignatureError:
        pass


def test_bunny_file_url_only_mp4_or_original():
    assert ent.bunny_file_url("vz-demo.b-cdn.net", GUID, "mp4", 1080) == \
        f"https://vz-demo.b-cdn.net/{GUID}/play_1080p.mp4"
    assert ent.bunny_file_url("vz-demo.b-cdn.net", GUID, "original", 2160) == \
        f"https://vz-demo.b-cdn.net/{GUID}/original"
    # Mai playlist HLS, mai host arbitrari, mai altezze fuori scala.
    assert ent.bunny_file_url("vz-demo.b-cdn.net", GUID, "hls", 1080) is None
    assert ent.bunny_file_url("example.org", GUID, "mp4", 1080) is None
    assert ent.bunny_file_url("vz-demo.b-cdn.net", GUID, "mp4", 999) is None
    assert ent.is_downloadable_content_type("video/mp4") is True
    assert ent.is_downloadable_content_type(
        "application/vnd.apple.mpegurl") is False
    assert ent.is_downloadable_content_type("text/html") is False
    assert ent.range_start("bytes=0-") == 0
    assert ent.range_start("bytes=500-999") == 500
    assert ent.range_start("bytes=-500") == -1
    assert ent.range_start("") is None
    disposition = ent.content_disposition("Città di prova 1080p.mp4")
    assert disposition.startswith("attachment;")
    assert "filename*=UTF-8''" in disposition


def test_admin_is_premium_like_superadmin():
    assert premium.is_premium(user(role="admin")) is True
    assert premium.is_premium(user(role="superadmin")) is True
    assert premium.is_premium(user()) is False
