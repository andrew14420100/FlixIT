"""Playlist video della scheda: formato, ordine, niente YouTube nel player, cache."""
from datetime import datetime, timedelta, timezone

from services.video_playlist import merge_items, official_links, same_video_key, to_item

APPLE = "https://play-edge.itunes.apple.com/WebObjects/MZPlayLocal.woa/hls/playlist.m3u8?cc=IT&a=1&id=43617967&aec=HD"


def test_link_ufficiali_solo_youtube_e_vimeo_ufficiali_italiano_prima():
    rows = official_links([
        {"site": "YouTube", "key": "aaa", "type": "Trailer", "iso_639_1": "en", "official": True, "published_at": "2024-01-02"},
        {"site": "YouTube", "key": "bbb", "type": "Teaser", "iso_639_1": "it", "official": True, "published_at": "2023-05-01"},
        {"site": "Dailymotion", "key": "ccc", "type": "Trailer", "iso_639_1": "it"},
        {"site": "Vimeo", "key": "123", "type": "Behind the Scenes", "iso_639_1": "en", "official": True},
        {"site": "YouTube", "key": "fan", "type": "Trailer", "iso_639_1": "it", "official": False},
        {"site": "YouTube", "key": "aaa", "type": "Trailer", "iso_639_1": "en", "official": True},
    ])
    assert [r["id"] for r in rows] == ["youtube:bbb", "youtube:aaa", "vimeo:123"]
    assert rows[0]["url"] == "https://www.youtube.com/watch?v=bbb" and rows[0]["languageLabel"] == "Italiano"
    assert rows[2]["kind"] == "Dietro le quinte"


def test_video_riproducibili_senza_doppioni_e_senza_youtube():
    a = to_item({"manifest_url": APPLE + "&l=it", "trailer_type": "Trailer ufficiale", "audio_language": "it-IT", "width": 1920, "height": 800, "source": "apple_itunes_it"})
    b = to_item({"manifest_url": APPLE + "&l=it-IT", "trailer_type": "Trailer", "audio_language": "it", "width": 1280, "height": 534, "source": "apple_itunes_it"})
    en = to_item({"manifest_url": APPLE.replace("43617967", "5"), "trailer_type": "Teaser", "audio_language": "en-US", "width": 3840, "height": 1600, "source": "apple_itunes_it"})
    yt = to_item({"trailer_url": "https://www.youtube.com/watch?v=x", "trailer_type": "Trailer"})
    assert yt is None
    assert same_video_key(a["url"]) == same_video_key(b["url"]) == "apple:43617967"
    items = merge_items([a, b, en])
    assert len(items) == 2
    assert items[0]["language"] == "it" and items[0]["width"] == 1920  # italiano prima, la versione più alta
    assert items[1]["kind"] == "Teaser" and items[1]["languageLabel"] == "Inglese" and items[1]["sourceLabel"] == "Apple TV"
    assert items[0]["hls"] is True


def test_endpoint_usa_la_cache_e_rifiuta_tipi_sbagliati(api, core):
    col = core.db["video_playlists"]
    now = datetime.now(timezone.utc)
    col.update_one({"type": "movie", "tmdbId": 999001}, {"$set": {
        "items": [{"id": "x", "url": APPLE, "title": "Trailer", "kind": "Trailer", "language": "it"}],
        "links": [{"id": "youtube:k", "url": "https://www.youtube.com/watch?v=k"}],
        "computedAt": now, "expiresAt": now + timedelta(days=1)}}, upsert=True)
    data = api.get("/api/public/videos/movie/999001").json()
    assert data["pending"] is False and data["items"][0]["url"] == APPLE and data["links"][0]["id"] == "youtube:k"
    assert api.get("/api/public/videos/film/1").status_code == 400
    col.delete_one({"type": "movie", "tmdbId": 999001})


def test_incorporamento_solo_se_l_autore_lo_permette():
    import asyncio
    import httpx
    from services.video_playlist import check_embeddable

    def handler(request):
        target = str(request.url)
        if "aperto" in target:
            return httpx.Response(200, json={"html": "<iframe>"})
        if "chiuso" in target:
            return httpx.Response(401, text="Unauthorized")
        return httpx.Response(404, text="Not Found")

    links = [
        {"id": "youtube:aperto", "site": "YouTube", "url": "https://www.youtube.com/watch?v=aperto"},
        {"id": "youtube:chiuso", "site": "YouTube", "url": "https://www.youtube.com/watch?v=chiuso"},
        {"id": "vimeo:sparito", "site": "Vimeo", "url": "https://vimeo.com/sparito"},
    ]

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await check_embeddable(links, http)

    rows = asyncio.run(run())
    assert [(r["id"], r["embeddable"]) for r in rows] == [("youtube:aperto", True), ("youtube:chiuso", False)]
