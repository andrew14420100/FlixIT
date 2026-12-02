"""Prezzi ufficiali di Apple TV (iTunes Store Italia) per il popup «Dove guardarlo».

Usa l'iTunes Search API pubblica di Apple: per i film restituisce i prezzi di
noleggio e acquisto in SD e HD, in euro. Le altre piattaforme non pubblicano
prezzi tramite un servizio ufficiale, quindi qui c'è solo Apple.
"""
import re
import time
import unicodedata
from typing import Optional

import httpx
from fastapi import APIRouter, Query

router = APIRouter()

_CACHE: dict = {}
_CACHE_SECONDS = 6 * 60 * 60
_SEARCH_URL = "https://itunes.apple.com/search"


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).casefold()
    return re.sub(r"[^a-z0-9]+", "", text)


def _price(value) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


async def _search(client: httpx.AsyncClient, term: str) -> list:
    response = await client.get(
        _SEARCH_URL,
        params={"term": term, "country": "it", "media": "movie", "entity": "movie", "limit": 15, "lang": "it_it"},
    )
    if response.status_code != 200:
        return []
    return (response.json() or {}).get("results") or []


def _pick(results: list, titles: list, year: Optional[int]):
    wanted = {_norm(t) for t in titles if t}
    best, best_score = None, -1
    for row in results:
        name = _norm(row.get("trackName"))
        if not name:
            continue
        score = 0
        if name in wanted:
            score += 10
        elif any(w and (w in name or name in w) for w in wanted):
            score += 4
        else:
            continue
        released = str(row.get("releaseDate") or "")[:4]
        if year and released.isdigit():
            gap = abs(int(released) - year)
            if gap == 0:
                score += 6
            elif gap == 1:
                score += 3
            else:
                score -= 8
        if score > best_score:
            best, best_score = row, score
    return best if best_score >= 8 else None


@router.get("/api/public/where-to-watch/apple-prices")
async def apple_prices(
    title: str = Query(..., min_length=1, max_length=200),
    original_title: str = Query("", max_length=200),
    year: Optional[int] = Query(None, ge=1880, le=2100),
):
    key = (_norm(title), _norm(original_title), year)
    hit = _CACHE.get(key)
    if hit and time.time() - hit[0] < _CACHE_SECONDS:
        return hit[1]

    titles = [title, original_title]
    match = None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            for term in [t for t in dict.fromkeys(titles) if t]:
                match = _pick(await _search(client, term), titles, year)
                if match:
                    break
    except Exception:
        return {"found": False}

    if not match:
        payload = {"found": False}
    else:
        payload = {
            "found": True,
            "url": match.get("trackViewUrl") or "",
            "currency": match.get("currency") or "EUR",
            "rent": {"SD": _price(match.get("trackRentalPrice")), "HD": _price(match.get("trackHdRentalPrice"))},
            "buy": {"SD": _price(match.get("trackPrice")), "HD": _price(match.get("trackHdPrice"))},
        }
    _CACHE[key] = (time.time(), payload)
    return payload


def register(app):
    app.include_router(router)
