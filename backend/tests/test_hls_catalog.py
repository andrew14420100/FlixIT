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


def test_catalog_series_without_first_episode_and_enabled_urls():
    movie = dict(media_type="movie", tmdb_id=42, title="Film", enabled=True,
                 hls_url="https://example.org/video.m3u8?secret=private")
    episode = dict(movie, media_type="tv", title="Serie", season=1, episode=9)
    first = dict(episode, episode=1, enabled=False)
    rows = [movie, episode, episode, first, dict(episode, season=2, episode=4),
            dict(movie, tmdb_id=2, hls_url="https://example.org/file.mp4"),
            dict(movie, tmdb_id=3, hls_url="", magnet="magnet:"),
            dict(movie, tmdb_id=4, bunny_state="pending")]
    db = {"torrent_sources": Collection(rows)}
    # Senza S1E1 la serie compare comunque, con gli episodi disponibili.
    result = hls_catalog(db)
    assert [r["title"] for r in result] == ["Film", "Serie"]
    assert result[1]["episodes"] == {"1": [9], "2": [4]}
    first["enabled"] = True
    result = hls_catalog(db)
    assert len(result) == 2
    assert result[1]["episodes"] == {"1": [1, 9], "2": [4]}
    assert "private" not in str(result)
    # Zero episodi validi: serie esclusa.
    first["enabled"] = False
    episode["enabled"] = False
    rows[4]["enabled"] = False
    movie["enabled"] = False
    assert hls_catalog(db) == []


def test_catalog_series_only_second_season():
    base = dict(media_type="tv", tmdb_id=63174, title="Lucifer", enabled=True,
                hls_url="https://example.org/v.m3u8")
    rows = [dict(base, season=2, episode=17), dict(base, season=2, episode=9),
            dict(base, season=2, episode=15),
            dict(base, tmdb_id=99, title="Vuota", season=2, episode=1, enabled=False)]
    result = hls_catalog({"torrent_sources": Collection(rows)})
    assert [r["title"] for r in result] == ["Lucifer"]
    assert result[0]["episodes"] == {"2": [9, 15, 17]}


def test_catalog_newest_first_by_added_date():
    base = dict(media_type="movie", enabled=True, hls_url="https://example.org/v.m3u8")
    rows = [
        dict(base, tmdb_id=1, title="Vecchio", created_at="2026-12-01T10:00:00+00:00"),
        dict(base, tmdb_id=2, title="Nuovo", created_at="2026-12-13T10:00:00+00:00"),
        dict(base, tmdb_id=3, title="Senza data"),
        dict(base, media_type="tv", tmdb_id=4, title="Serie", season=1, episode=1,
             created_at="2026-12-02T10:00:00+00:00"),
        dict(base, media_type="tv", tmdb_id=4, title="Serie", season=1, episode=2,
             created_at="2026-12-14T10:00:00+00:00"),
    ]
    result = hls_catalog({"torrent_sources": Collection(rows)})
    assert [r["title"] for r in result] == ["Serie", "Nuovo", "Vecchio", "Senza data"]
    assert result[0]["added_at"] == "2026-12-14T10:00:00+00:00"
