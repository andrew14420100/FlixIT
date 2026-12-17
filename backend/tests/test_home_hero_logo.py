"""Regressione Hero home: logo ufficiale e copertina titolata nel bootstrap."""
import asyncio

from services import home_bootstrap as home


def test_hydrate_hero_artwork_preserves_logo_and_titled_backdrop():
    hero = {
        "contentId": "123",
        "mediaType": "tv",
        "detail": {
            "name": "Titolo",
            "backdrop_path": "/backdrop.jpg",
            "poster_path": "/poster.jpg",
            "titled_backdrop_path": "/titled.jpg",
            "logo_path": "/logo.png",
        },
        "assets": {},
    }

    hydrated = asyncio.run(home._hydrate_hero_artwork(hero))

    assert hydrated["assets"]["logo_path"] == "https://image.tmdb.org/t/p/w500/logo.png"
    assert hydrated["assets"]["logo_url"] == hydrated["assets"]["logo_path"]
    assert hydrated["assets"]["titled_backdrop_path"] == "/titled.jpg"
    assert hydrated["assets"]["titled_backdrop_url"].endswith("/original/titled.jpg")
    assert hydrated["assets"]["hero_backdrop_path"].endswith("/original/backdrop.jpg")


def test_hydrate_hero_artwork_keeps_logo_even_without_backdrop_or_poster():
    hero = {
        "contentId": "456",
        "mediaType": "movie",
        "detail": {"title": "Film", "logo_path": "/only-logo.png"},
        "assets": {"titled_backdrop_path": "/only-titled.jpg"},
    }

    hydrated = asyncio.run(home._hydrate_hero_artwork(hero))

    assert hydrated["assets"]["logo_path"].endswith("/w500/only-logo.png")
    assert hydrated["assets"]["titled_backdrop_path"] == "/only-titled.jpg"
