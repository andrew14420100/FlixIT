"""Riconoscimento titoli da nomi file stile release (caso Buen Camino)."""
import asyncio

import pytest
from fastapi import HTTPException

import studio_dashboard as studio


def fake_tmdb(catalog):
    """fetch_tmdb finto: catalog = {(kind, query): [risultati]}; registra le query."""
    calls = []

    async def fetch(path, params=None):
        calls.append((path, params))
        if path.startswith("/search/"):
            kind = path.split("/")[2]
            results = catalog.get((kind, params["query"]), [])
            return {"results": results, "total_pages": 1}
        parts = path.strip("/").split("/")
        if len(parts) == 2:  # /movie/ID o /tv/ID
            return {"id": int(parts[1]), "title": "Titolo", "name": "Titolo"}
        return {"episode_number": int(parts[-1])}  # episodio

    fetch.calls = calls
    return fetch


def identify(fetch, stem):
    return asyncio.run(studio.identify_target(fetch, stem))


def test_buen_camino_release_name():
    fetch = fake_tmdb({("movie", "Buen Camino"): [{"id": 42, "title": "Buen Camino"}]})
    key, _ = identify(fetch, "Buen Camino 2025 2160p NF WEB-DL DD 5 1 H 265-playWEB")
    assert key == "movie/42"
    search = fetch.calls[0]
    assert search[1]["query"] == "Buen Camino"
    assert search[1]["primary_release_year"] == "2025"


def test_dotted_release_name():
    fetch = fake_tmdb({("movie", "Buen Camino"): [{"id": 42, "title": "Buen Camino"}]})
    key, _ = identify(fetch, "Buen.Camino.2025.2160p.NF.WEB-DL.DD5.1.H.265-playWEB")
    assert key == "movie/42"
    assert fetch.calls[0][1]["primary_release_year"] == "2025"


def test_release_name_without_year():
    fetch = fake_tmdb({("movie", "Buen Camino"): [{"id": 42, "title": "Buen Camino"}]})
    key, _ = identify(fetch, "Buen Camino 2160p WEBRip x265")
    assert key == "movie/42"
    assert "primary_release_year" not in fetch.calls[0][1]


def test_title_that_is_a_year():
    fetch = fake_tmdb({("movie", "1917"): [{"id": 7, "title": "1917"}]})
    key, _ = identify(fetch, "1917 (2019)")
    assert key == "movie/7"
    assert fetch.calls[0][1]["primary_release_year"] == "2019"
    fetch = fake_tmdb({("movie", "1917"): [{"id": 7, "title": "1917"}]})
    key, _ = identify(fetch, "1917 2019 2160p BluRay")
    assert key == "movie/7"
    assert fetch.calls[0][1]["query"] == "1917"
    assert fetch.calls[0][1]["primary_release_year"] == "2019"


def test_title_with_future_year():
    fetch = fake_tmdb({("movie", "Blade Runner 2049"): [{"id": 9, "title": "Blade Runner 2049"}]})
    key, _ = identify(fetch, "Blade Runner 2049 2017 2160p WEB-DL")
    assert key == "movie/9"
    assert fetch.calls[0][1]["query"] == "Blade Runner 2049"
    assert fetch.calls[0][1]["primary_release_year"] == "2017"
    fetch = fake_tmdb({("movie", "Blade Runner 2049"): [{"id": 9, "title": "Blade Runner 2049"}]})
    key, _ = identify(fetch, "Blade Runner 2049 2160p WEB-DL")
    assert key == "movie/9"
    assert "primary_release_year" not in fetch.calls[0][1]


def test_title_starting_with_year():
    title = "2001 Odissea nello spazio"
    fetch = fake_tmdb({("movie", title): [{"id": 11, "title": title}]})
    key, _ = identify(fetch, f"{title} 1968 1080p BluRay")
    assert key == "movie/11"
    assert fetch.calls[0][1]["query"] == title
    assert fetch.calls[0][1]["primary_release_year"] == "1968"


def test_ambiguity_still_rejected():
    fetch = fake_tmdb({("movie", "Buen Camino"): [
        {"id": 42, "title": "Buen Camino"}, {"id": 43, "title": "Buen Camino"}]})
    with pytest.raises(HTTPException) as error:
        identify(fetch, "Buen Camino 2025 2160p NF WEB-DL")
    assert error.value.status_code == 422
    # Più match esatti già con l'anno: nessuna seconda ricerca senza anno.
    assert len([1 for path, _ in fetch.calls if path.startswith("/search/")]) == 1


def test_andrea_bracket_format_unchanged():
    fetch = fake_tmdb({("tv", "Lucifer"): [{"id": 63174, "name": "Lucifer"}]})
    key, _ = identify(fetch, "Lucifer [s2] [e9] [9] [m1440p] [2K] (2016) [ID221]")
    assert key == "tv/63174/2/9"
    assert fetch.calls[0][1]["query"] == "Lucifer"
    assert fetch.calls[0][1]["first_air_date_year"] == "2016"


def test_episode_release_name():
    fetch = fake_tmdb({("tv", "Lucifer"): [{"id": 63174, "name": "Lucifer"}]})
    key, _ = identify(fetch, "Lucifer S02E09 2160p NF WEB-DL")
    assert key == "tv/63174/2/9"
    assert fetch.calls[0][1]["query"] == "Lucifer"


def test_automatic_target_bunny_path():
    from services import bunny_stream
    fetch = fake_tmdb({("movie", "Buen Camino"): [{"id": 42, "title": "Buen Camino"}],
                       ("tv", "Lucifer"): [{"id": 63174, "name": "Lucifer"}]})
    target, _ = asyncio.run(bunny_stream.automatic_target(
        "Buen Camino 2025 2160p NF WEB-DL DD 5 1 H 265-playWEB.mkv", fetch))
    assert target == {"media_type": "movie", "tmdb_id": 42, "season": None, "episode": None}
    target, _ = asyncio.run(bunny_stream.automatic_target(
        "Lucifer [s2] [e9] [9] [m1440p] [2K] (2016) [ID221].mp4", fetch))
    assert target == {"media_type": "tv", "tmdb_id": 63174, "season": 2, "episode": 9}


def test_explicit_tmdb_id_unchanged():
    fetch = fake_tmdb({})
    key, _ = identify(fetch, "Qualsiasi cosa 2025 2160p [tmdb-123]")
    assert key == "movie/123"
    assert not any(path.startswith("/search/") for path, _ in fetch.calls)


def year_aware_tmdb(catalog):
    """Come fake_tmdb, ma il filtro anno esclude davvero i titoli di altri anni."""
    calls = []

    async def fetch(path, params=None):
        calls.append((path, params))
        if path.startswith("/search/"):
            kind = path.split("/")[2]
            results = catalog.get((kind, params["query"]), [])
            year = params.get("primary_release_year") or params.get("first_air_date_year")
            if year:
                results = [x for x in results
                           if (x.get("release_date") or x.get("first_air_date") or "")[:4] == year]
            return {"results": results, "total_pages": 1}
        parts = path.strip("/").split("/")
        if len(parts) == 2:
            return {"id": int(parts[1]), "title": "Titolo", "name": "Titolo"}
        return {"episode_number": int(parts[-1])}

    fetch.calls = calls
    return fetch


ENDGAME = {"id": 299534, "title": "Avengers: Endgame", "release_date": "2019-04-24"}


def test_avengers_wrong_year_and_suffixes():
    # Foto Bunny: anno 2026 sbagliato, [ID20489] non TMDB, suffisso _t1.
    from services import bunny_stream
    fetch = year_aware_tmdb({("movie", "Avengers Endgame"): [ENDGAME]})
    target, _ = asyncio.run(bunny_stream.automatic_target(
        "Avengers - Endgame [m2160p] [4K] (2026) [ID20489]_t1.mkv", fetch))
    assert target == {"media_type": "movie", "tmdb_id": 299534, "season": None, "episode": None}
    searches = [params for path, params in fetch.calls if path.startswith("/search/")]
    assert searches[0]["primary_release_year"] == "2026"
    assert "primary_release_year" not in searches[1]


def test_wrong_year_ambiguity_still_rejected():
    fetch = year_aware_tmdb({("movie", "Avengers Endgame"): [
        ENDGAME, {"id": 1, "title": "Avengers: Endgame", "release_date": "2026-01-01"}]})
    # Con anno 2026 il match è unico e vince quello: nessuna ambiguità.
    key, _ = identify(fetch, "Avengers - Endgame (2026) [ID20489]_t1")
    assert key == "movie/1"
    fetch = year_aware_tmdb({("movie", "Avengers Endgame"): [
        ENDGAME, {"id": 2, "title": "Avengers: Endgame", "release_date": "2020-01-01"}]})
    # Anno sbagliato e due titoli esatti: resta pending, non sceglie a caso.
    with pytest.raises(HTTPException) as error:
        identify(fetch, "Avengers - Endgame (2026) [ID20489]_t1")
    assert error.value.status_code == 422


def test_copy_suffixes_ignored_without_year():
    fetch = fake_tmdb({("movie", "Avengers Endgame"): [ENDGAME]})
    key, _ = identify(fetch, "Avengers - Endgame [ID20489]_t1")
    assert key == "movie/299534"
    assert fetch.calls[0][1]["query"] == "Avengers Endgame"
    for stem in ("Avengers - Endgame_part1", "Avengers - Endgame CD2",
                 "Avengers - Endgame ID20489", "Avengers - Endgame Part 1"):
        fetch = fake_tmdb({("movie", "Avengers Endgame"): [ENDGAME]})
        key, _ = identify(fetch, stem)
        assert key == "movie/299534", stem


def test_spiderman_photo_name_parses():
    # Il nome è a posto: il problema foto è "0 Bytes" lato Bunny, non il parser.
    from services import bunny_stream
    fetch = year_aware_tmdb({("movie", "Spider-Man Far From Home"): [
        {"id": 429617, "title": "Spider-Man: Far From Home", "release_date": "2019-07-02"}]})
    target, _ = asyncio.run(bunny_stream.automatic_target(
        "Spider-Man - Far From Home [m2160p] [4K] (2019) [ID20490].mkv", fetch))
    assert target == {"media_type": "movie", "tmdb_id": 429617, "season": None, "episode": None}
    searches = [params for path, params in fetch.calls if path.startswith("/search/")]
    assert len(searches) == 1 and searches[0]["primary_release_year"] == "2019"
