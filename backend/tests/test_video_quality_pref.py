"""Preferenza di qualità dei trailer nelle impostazioni dell'account."""


def test_preferenza_salvata_e_letta_solo_dal_proprio_account(api, make_user):
    user, token = make_user()
    assert api.get("/api/user/alerts", token=token).json()["video_quality"] == "auto"
    assert api.request("PUT", "/api/user/video-quality", token=token, json={"quality": "saver"}).json() == {"quality": "saver"}
    assert api.get("/api/user/alerts", token=token).json()["video_quality"] == "saver"
    assert api.request("PUT", "/api/user/video-quality", token=token, json={"quality": "4k-sempre"}).status_code == 400
    assert api.request("PUT", "/api/user/video-quality", json={"quality": "max"}).status_code in (401, 403)
    _, other = make_user()
    assert api.get("/api/user/alerts", token=other).json()["video_quality"] == "auto"
