from torrent_sources import hls_catalog


class Collection:
    def __init__(self, rows):
        self.rows = rows

    def find(self, query, fields):
        assert query["enabled"] is True
        assert query["hls_url"]["$type"] == "string"
        self.results = [r for r in self.rows if r["enabled"] and r.get("hls_url")
                        and r.get("bunny_state") not in query["bunny_state"]["$nin"]]
        return self

    def sort(self, key, order):
        return self.results


def test_catalog_requires_first_episode_and_enabled_urls():
    movie = dict(media_type="movie", tmdb_id=42, title="Film", enabled=True,
                 hls_url="https://example.org/video.m3u8?secret=private")
    episode = dict(movie, media_type="tv", title="Serie", season=1, episode=9)
    first = dict(episode, episode=1, enabled=False)
    rows = [movie, episode, episode, first, dict(episode, season=2, episode=4),
            dict(movie, tmdb_id=2, hls_url="https://example.org/file.mp4"),
            dict(movie, tmdb_id=3, hls_url="", magnet="magnet:"),
            dict(movie, tmdb_id=4, bunny_state="pending")]
    db = {"torrent_sources": Collection(rows)}
    assert [r["title"] for r in hls_catalog(db)] == ["Film"]
    first["enabled"] = True
    result = hls_catalog(db)
    assert len(result) == 2
    assert result[1]["episodes"] == {"1": [1, 9], "2": [4]}
    assert "private" not in str(result)
    first["enabled"] = False
    movie["enabled"] = False
    assert hls_catalog(db) == []
